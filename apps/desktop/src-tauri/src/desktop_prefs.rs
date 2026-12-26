//! Fixed settings of this computer: sign-in start, tray, sleep, downloads and disk use.
use crate::{
    code_workspace::{REPARSE, blocking},
    menu_folder::{local_path, pick, pick_save},
    menu_window, packaged_workspace_window, quick_window,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
use tauri::{
    AppHandle, Emitter, Manager, State, UserAttentionType, WebviewWindow, Window, WindowEvent,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use windows::{
    Win32::{
        Foundation::{ERROR_ALREADY_EXISTS, GetLastError},
        System::{
            Registry::{
                HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW,
                RegSetKeyValueW,
            },
            Threading::{CreateEventW, INFINITE, SetEvent, WaitForSingleObject},
        },
        UI::WindowsAndMessaging::{ASFW_ANY, AllowSetForegroundWindow},
    },
    core::{PCWSTR, w},
};

const FILE: &str = "desktop-settings.json";
const CLEAR: &str = "clear-cache";
const HIDDEN: &str = "--hidden";
const TRAY: &str = "genyxo";
const FAILED: &str = "failed";
const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const VALUE: PCWSTR = w!("Genyxo Desktop");
const MAX_FILE: usize = 48 * 1024 * 1024;
const MAX_WALK: usize = 400_000;
const CACHE: [&str; 10] = [
    "Default/Cache",
    "Default/Code Cache",
    "Default/GPUCache",
    "Default/DawnGraphiteCache",
    "Default/DawnWebGPUCache",
    "Default/Shared Dictionary",
    "GrShaderCache",
    "GraphiteDawnCache",
    "ShaderCache",
    "component_crx_cache",
];
type Reply<T> = Result<T, &'static str>;

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Awake {
    #[default]
    Off,
    Working,
    Always,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct Prefs {
    pub(crate) tray: bool,
    pub(crate) close_to_tray: bool,
    pub(crate) start_hidden: bool,
    pub(crate) awake: Awake,
    pub(crate) quick: bool,
    pub(crate) quick_key: String,
    pub(crate) dictate: bool,
    pub(crate) dictate_key: String,
    pub(crate) downloads: Option<String>,
    pub(crate) ask_where: bool,
    pub(crate) cache_limit: u32,
    pub(crate) words: Vec<String>,
}
impl Default for Prefs {
    fn default() -> Self {
        Self {
            tray: false,
            close_to_tray: false,
            start_hidden: false,
            awake: Awake::Off,
            quick: false,
            quick_key: "Ctrl+Alt+Space".into(),
            dictate: false,
            dictate_key: "Ctrl+Alt+KeyD".into(),
            downloads: None,
            ask_where: false,
            cache_limit: 0,
            words: Vec::new(),
        }
    }
}
impl Prefs {
    fn valid(&self) -> bool {
        quick_window::key(&self.quick_key).is_some()
            && quick_window::key(&self.dictate_key).is_some()
            && (self.quick_key != self.dictate_key || !self.quick || !self.dictate)
            && [0, 256, 512, 1024, 2048].contains(&self.cache_limit)
            && self.words.len() <= 4
            && self.words.iter().all(|word| {
                !word.is_empty() && word.len() <= 120 && !word.chars().any(char::is_control)
            })
    }
}

#[derive(Default)]
pub(crate) struct Desk {
    prefs: Mutex<Prefs>,
    busy: AtomicBool,
    shown: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct View {
    #[serde(flatten)]
    prefs: Prefs,
    autostart: bool,
    downloads_folder: Option<String>,
    refused: Vec<&'static str>,
}

fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok()
}

pub(crate) fn current(app: &AppHandle) -> Prefs {
    app.try_state::<Desk>()
        .and_then(|desk| desk.prefs.lock().ok().map(|prefs| prefs.clone()))
        .unwrap_or_default()
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

fn launch_line(hidden: bool) -> Option<String> {
    let path = std::env::current_exe().ok()?;
    let path = path.to_str()?;
    Some(if hidden {
        format!("\"{path}\" {HIDDEN}")
    } else {
        format!("\"{path}\"")
    })
}

fn autostart() -> bool {
    let mut buffer = [0_u16; 1024];
    let mut size = size_of_val(&buffer) as u32;
    let found = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            RUN,
            VALUE,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if found.is_err() {
        return false;
    }
    let length = buffer.iter().position(|c| *c == 0).unwrap_or(buffer.len());
    let saved = String::from_utf16_lossy(&buffer[..length]).to_lowercase();
    launch_line(false).is_some_and(|line| saved.starts_with(&line.to_lowercase()))
}

fn set_autostart(on: bool, hidden: bool) -> Reply<()> {
    if !on {
        if autostart() {
            unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, VALUE) }
                .ok()
                .map_err(|_| FAILED)?;
        }
        return Ok(());
    }
    let line = wide(&launch_line(hidden).ok_or(FAILED)?);
    unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            RUN,
            VALUE,
            REG_SZ.0,
            Some(line.as_ptr().cast()),
            size_of_val(line.as_slice()) as u32,
        )
    }
    .ok()
    .map_err(|_| FAILED)
}

fn view(app: &AppHandle) -> View {
    let prefs = current(app);
    let folder = prefs
        .downloads
        .clone()
        .or_else(|| Some(app.path().download_dir().ok()?.to_str()?.to_owned()));
    View {
        autostart: autostart(),
        downloads_folder: folder,
        refused: quick_window::refused(app),
        prefs,
    }
}

fn keep(app: &AppHandle, prefs: &Prefs) -> Reply<()> {
    let folder = data_dir(app).ok_or(FAILED)?;
    let raw = serde_json::to_vec(prefs).map_err(|_| FAILED)?;
    let fresh = folder.join(format!("{FILE}.new"));
    fs::write(&fresh, raw)
        .and_then(|()| fs::rename(&fresh, folder.join(FILE)))
        .map_err(|_| FAILED)
}

pub(crate) fn show_main(app: &AppHandle) {
    let Some(main) = app.get_webview_window("main") else {
        let _ = crate::open_main(app);
        return;
    };
    let first = app
        .try_state::<Desk>()
        .is_some_and(|desk| !desk.shown.swap(true, Ordering::AcqRel));
    if first && !main.is_visible().unwrap_or(true) {
        let _ = main.maximize();
    }
    let _ = menu_window::focus(&main);
}

fn tray(app: &AppHandle, prefs: &Prefs) -> tauri::Result<()> {
    if !prefs.tray {
        app.remove_tray_by_id(TRAY);
        return Ok(());
    }
    let word = |index: usize, usual: &str| {
        prefs
            .words
            .get(index)
            .cloned()
            .unwrap_or_else(|| usual.to_owned())
    };
    let open = MenuItem::with_id(app, "open", word(0, "Open Genyxo"), true, None::<&str>)?;
    let new = MenuItem::with_id(app, "new", word(1, "New chat"), true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", word(2, "Settings"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", word(3, "Quit"), true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &new, &settings, &line, &quit])?;
    if let Some(tray) = app.tray_by_id(TRAY) {
        return tray.set_menu(Some(menu));
    }
    let mut builder = TrayIconBuilder::with_id(TRAY)
        .tooltip("Genyxo")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit" => app.exit(0),
            id @ ("open" | "new" | "settings") => {
                show_main(app);
                if id != "open" {
                    let _ = app.emit_to("main", "desktop:tray", id);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app).map(|_| ())
}

fn apply(app: &AppHandle, prefs: &Prefs) -> Reply<()> {
    let handle = app.clone();
    let wanted = prefs.clone();
    app.run_on_main_thread(move || {
        let _ = tray(&handle, &wanted);
    })
    .map_err(|_| FAILED)?;
    quick_window::apply(app, prefs, awake(app, prefs))
}

fn awake(app: &AppHandle, prefs: &Prefs) -> bool {
    match prefs.awake {
        Awake::Off => false,
        Awake::Always => true,
        Awake::Working => app
            .try_state::<Desk>()
            .is_some_and(|desk| desk.busy.load(Ordering::Acquire)),
    }
}

pub(crate) fn only_one() -> bool {
    let Ok(event) = (unsafe { CreateEventW(None, false, false, w!("Local\\GenyxoDesktop.Show")) })
    else {
        return true;
    };
    if unsafe { GetLastError() } != ERROR_ALREADY_EXISTS {
        return true;
    }
    if !std::env::args().any(|word| word == HIDDEN) {
        unsafe {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let _ = SetEvent(event);
        }
    }
    false
}

fn listen_for_second_start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let Ok(event) =
            (unsafe { CreateEventW(None, false, false, w!("Local\\GenyxoDesktop.Show")) })
        else {
            return;
        };
        while unsafe { WaitForSingleObject(event, INFINITE) }.0 == 0 {
            let handle = app.clone();
            if app.run_on_main_thread(move || show_main(&handle)).is_err() {
                return;
            }
        }
    });
}

pub(crate) fn prepare(app: &AppHandle) {
    let folder = data_dir(app);
    let prefs = folder
        .as_ref()
        .and_then(|folder| fs::read(folder.join(FILE)).ok())
        .and_then(|raw| serde_json::from_slice::<Prefs>(&raw).ok())
        .filter(Prefs::valid)
        .unwrap_or_default();
    if let Some(folder) = &folder {
        let asked = fs::remove_file(folder.join(CLEAR)).is_ok();
        let limit = u64::from(prefs.cache_limit) * 1024 * 1024;
        if asked || (limit > 0 && cache_size(folder).0 > limit) {
            for part in CACHE {
                let _ = fs::remove_dir_all(folder.join("EBWebView").join(part));
            }
        }
    }
    app.manage(Desk {
        prefs: Mutex::new(prefs),
        ..Desk::default()
    });
}

pub(crate) fn hidden_start(app: &AppHandle) -> bool {
    let prefs = current(app);
    prefs.tray && prefs.start_hidden && std::env::args().any(|word| word == HIDDEN)
}

pub(crate) fn begin(app: &AppHandle) {
    listen_for_second_start(app);
    let _ = apply(app, &current(app));
}

pub(crate) fn started(app: &AppHandle) -> bool {
    app.try_state::<Desk>()
        .is_some_and(|desk| desk.shown.load(Ordering::Acquire))
}

pub(crate) fn seen(app: &AppHandle) {
    if let Some(desk) = app.try_state::<Desk>() {
        desk.shown.store(true, Ordering::Release);
    }
}

pub(crate) fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    let app = window.app_handle();
    let prefs = current(app);
    if window.label() == "main" && prefs.tray && prefs.close_to_tray {
        api.prevent_close();
        let _ = window.hide();
    }
}

#[tauri::command]
pub(crate) async fn desktop_prefs(app: AppHandle, window: WebviewWindow) -> Reply<View> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    Ok(view(&app))
}

#[tauri::command]
pub(crate) async fn desktop_prefs_save(
    app: AppHandle,
    window: WebviewWindow,
    desk: State<'_, Desk>,
    prefs: Prefs,
    autostart: bool,
) -> Reply<View> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    let before = current(&app);
    let next = Prefs {
        downloads: before.downloads.clone(),
        ..prefs
    };
    if !next.valid() {
        return Err("invalid");
    }
    set_autostart(autostart, next.start_hidden && next.tray)?;
    keep(&app, &next)?;
    *desk.prefs.lock().map_err(|_| FAILED)? = next.clone();
    apply(&app, &next)?;
    Ok(view(&app))
}

#[tauri::command]
pub(crate) async fn desktop_prefs_folder(
    app: AppHandle,
    window: WebviewWindow,
    desk: State<'_, Desk>,
    usual: bool,
) -> Reply<View> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    let chosen = if usual {
        None
    } else {
        let Some(folder) = pick(&window).await? else {
            return Ok(view(&app));
        };
        if !local_path(&folder) {
            return Err("denied");
        }
        Some(folder.to_str().ok_or("invalid")?.to_owned())
    };
    let next = Prefs {
        downloads: chosen,
        ..current(&app)
    };
    keep(&app, &next)?;
    *desk.prefs.lock().map_err(|_| FAILED)? = next;
    Ok(view(&app))
}

#[tauri::command]
pub(crate) async fn desktop_busy(
    app: AppHandle,
    window: WebviewWindow,
    desk: State<'_, Desk>,
    busy: bool,
) -> Reply<()> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    desk.busy.store(busy, Ordering::Release);
    let prefs = current(&app);
    if prefs.awake == Awake::Working {
        quick_window::stay_awake(&app, busy);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_flash(window: WebviewWindow) -> Reply<()> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    if window.is_focused().unwrap_or(true) {
        return Ok(());
    }
    window
        .request_user_attention(Some(UserAttentionType::Informational))
        .map_err(|_| FAILED)
}

fn file_name(name: &str) -> Option<String> {
    let clean: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"\/:*?"<>|"#.contains(c) {
                '-'
            } else {
                c
            }
        })
        .take(120)
        .collect();
    let clean = clean.trim_matches([' ', '.']);
    let extension = Path::new(clean).extension()?.to_str()?.to_ascii_lowercase();
    [
        "csv", "json", "txt", "md", "pdf", "png", "jpg", "jpeg", "webp", "gif", "svg", "html",
        "css", "ts", "tsx", "js", "jsx", "py", "rs", "go", "java", "kt", "c", "h", "cpp", "cs",
        "rb", "php", "sql", "yml", "yaml", "toml", "xml", "docx", "xlsx", "pptx", "zip", "mp3",
        "wav", "tex", "mmd", "diff",
    ]
    .contains(&extension.as_str())
    .then(|| clean.to_owned())
}

fn free_path(folder: &Path, name: &str) -> Option<PathBuf> {
    let plain = Path::new(name);
    let stem = plain.file_stem()?.to_str()?;
    let extension = plain.extension()?.to_str()?;
    (0..1_000)
        .map(|index| {
            folder.join(if index == 0 {
                name.to_owned()
            } else {
                format!("{stem} ({index}).{extension}")
            })
        })
        .find(|path| !path.exists())
}

#[tauri::command]
pub(crate) async fn desktop_save_file(
    app: AppHandle,
    window: WebviewWindow,
    name: String,
    data: String,
) -> Reply<Option<String>> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    if data.len() > MAX_FILE {
        return Err("large");
    }
    let name = file_name(&name).ok_or("invalid")?;
    let bytes = STANDARD.decode(data).map_err(|_| "invalid")?;
    let prefs = current(&app);
    let folder = prefs
        .downloads
        .map(PathBuf::from)
        .filter(|folder| local_path(folder))
        .or_else(|| app.path().download_dir().ok())
        .ok_or(FAILED)?;
    let target = if prefs.ask_where {
        match pick_save(&window, &name).await? {
            Some(path) => path,
            None => return Ok(None),
        }
    } else {
        free_path(&folder, &name).ok_or(FAILED)?
    };
    let shown = target
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::to_owned);
    blocking(move || fs::write(target, bytes).map_err(|_| FAILED)).await?;
    Ok(shown)
}

fn measure(path: &Path, left: &mut usize) -> (u64, u64) {
    let mut total = (0, 0);
    let mut waiting = vec![path.to_path_buf()];
    while let Some(folder) = waiting.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            if *left == 0 {
                return total;
            }
            *left -= 1;
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.file_attributes() & REPARSE != 0 {
                continue;
            }
            if meta.is_dir() {
                waiting.push(entry.path());
            } else {
                total.0 += meta.len();
                total.1 += 1;
            }
        }
    }
    total
}

pub(crate) fn folder_size(path: &Path) -> u64 {
    measure(path, &mut MAX_WALK.clone()).0
}

fn cache_size(folder: &Path) -> (u64, u64) {
    let mut left = MAX_WALK;
    CACHE.iter().fold((0, 0), |sum, part| {
        let found = measure(&folder.join("EBWebView").join(part), &mut left);
        (sum.0 + found.0, sum.1 + found.1)
    })
}

#[derive(Serialize)]
pub(crate) struct Usage {
    id: &'static str,
    bytes: u64,
    files: u64,
}
#[derive(Serialize)]
pub(crate) struct Storage {
    parts: Vec<Usage>,
    clearing: bool,
}

fn storage(folder: &Path) -> Storage {
    let mut left = MAX_WALK;
    let all = measure(folder, &mut left);
    let cache = cache_size(folder);
    let fonts = measure(&folder.join("fonts"), &mut left);
    let local = ["Local Storage", "IndexedDB", "Session Storage"]
        .iter()
        .map(|part| measure(&folder.join("EBWebView/Default").join(part), &mut left))
        .fold((0, 0), |sum, found| (sum.0 + found.0, sum.1 + found.1));
    let rest = |all: u64, parts: [u64; 3]| all.saturating_sub(parts.iter().sum());
    Storage {
        parts: vec![
            Usage {
                id: "cache",
                bytes: cache.0,
                files: cache.1,
            },
            Usage {
                id: "fonts",
                bytes: fonts.0,
                files: fonts.1,
            },
            Usage {
                id: "local",
                bytes: local.0,
                files: local.1,
            },
            Usage {
                id: "engine",
                bytes: rest(all.0, [cache.0, fonts.0, local.0]),
                files: rest(all.1, [cache.1, fonts.1, local.1]),
            },
        ],
        clearing: folder.join(CLEAR).exists(),
    }
}

#[tauri::command]
pub(crate) async fn desktop_storage(app: AppHandle, window: WebviewWindow) -> Reply<Storage> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    let folder = data_dir(&app).ok_or(FAILED)?;
    blocking(move || Ok(storage(&folder))).await
}

#[tauri::command]
pub(crate) async fn desktop_storage_clear(
    app: AppHandle,
    window: WebviewWindow,
    part: String,
    undo: bool,
) -> Reply<Storage> {
    if !packaged_workspace_window(&window) {
        return Err("denied");
    }
    let folder = data_dir(&app).ok_or(FAILED)?;
    blocking(move || {
        let mark = folder.join(CLEAR);
        match (part.as_str(), undo) {
            ("cache", false) => fs::write(mark, b"").map_err(|_| FAILED)?,
            ("cache", true) => {
                if mark.exists() {
                    fs::remove_file(mark).map_err(|_| FAILED)?;
                }
            }
            ("fonts", false) => {
                let fonts = folder.join("fonts");
                if fonts.exists() {
                    fs::remove_dir_all(fonts).map_err(|_| FAILED)?;
                }
            }
            _ => return Err("invalid"),
        }
        Ok(storage(&folder))
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_storage_open(
    app: AppHandle,
    window: WebviewWindow,
    downloads: bool,
) -> Reply<()> {
    menu_window::trusted_owner(&window)?;
    let folder = if downloads {
        view(&app).downloads_folder.map(PathBuf::from)
    } else {
        data_dir(&app)
    }
    .filter(|folder| folder.is_dir())
    .ok_or("missing")?;
    let path = format!("{}\\", folder.to_string_lossy().trim_end_matches('\\'));
    crate::official_web::open_system_browser(&path).map_err(|_| FAILED)
}

#[tauri::command]
pub(crate) async fn desktop_restart(app: AppHandle, window: WebviewWindow) -> Reply<()> {
    menu_window::trusted_owner(&window)?;
    let line = std::env::current_exe().map_err(|_| FAILED)?;
    std::process::Command::new(line)
        .arg("--again")
        .spawn()
        .map_err(|_| FAILED)?;
    app.exit(0);
    Ok(())
}

pub(crate) fn wait_for_previous() {
    if !std::env::args().any(|word| word == "--again") {
        return;
    }
    for _ in 0..100 {
        let event = unsafe { CreateEventW(None, false, false, w!("Local\\GenyxoDesktop.Show")) };
        let taken = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        if let Ok(event) = event {
            let _ = unsafe { windows::Win32::Foundation::CloseHandle(event) };
        }
        if !taken {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_settings_are_checked_and_old_files_still_open() {
        let old: Prefs = serde_json::from_str(r#"{"tray":true}"#).unwrap();
        assert!(old.tray && old.valid());
        assert_eq!(old.quick_key, "Ctrl+Alt+Space");
        let same = Prefs {
            quick: true,
            dictate: true,
            dictate_key: "Ctrl+Alt+Space".into(),
            ..Prefs::default()
        };
        assert!(!same.valid());
        let odd = Prefs {
            cache_limit: 3,
            ..Prefs::default()
        };
        assert!(!odd.valid());
        let word = Prefs {
            words: vec!["a\nb".into()],
            ..Prefs::default()
        };
        assert!(!word.valid());
    }

    #[test]
    fn saved_files_keep_a_plain_name_of_a_known_kind() {
        assert_eq!(file_name("a/b:c.csv").as_deref(), Some("a-b-c.csv"));
        assert_eq!(file_name("..\\x.json").as_deref(), Some("-x.json"));
        for bad in ["run.exe", "a.bat", "a.lnk", "plain", "x.ps1", ""] {
            assert!(file_name(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn sizes_are_split_by_kind_and_names_never_overwrite() {
        let root = std::env::temp_dir().join(format!("genyxo-storage-{}", std::process::id()));
        let cache = root.join("EBWebView/Default/Cache");
        fs::create_dir_all(&cache).unwrap();
        fs::create_dir_all(root.join("fonts")).unwrap();
        fs::write(cache.join("a"), [0; 10]).unwrap();
        fs::write(root.join("fonts/b"), [0; 5]).unwrap();
        fs::write(root.join("c.json"), [0; 2]).unwrap();
        let found = storage(&root);
        let bytes: Vec<u64> = found.parts.iter().map(|part| part.bytes).collect();
        assert_eq!(bytes, [10, 5, 0, 2]);
        assert_eq!(free_path(&root, "c.json").unwrap(), root.join("c (1).json"));
        fs::remove_dir_all(root).unwrap();
    }
}
