//! Fixed settings of this computer: sign-in start, tray, sleep, downloads and disk use.
#[cfg(windows)]
use crate::os::icon;
use crate::{
    code_workspace::blocking,
    menu_folder::{local_path, pick, pick_save},
    menu_window,
    os::{
        files::linked,
        keys,
        startup::{self, autostart, set_autostart, web_cache, web_local},
    },
    packaged_workspace_window, quick_window,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
#[cfg(any(target_os = "macos", test))]
use tauri::image::Image;
use tauri::{
    AppHandle, Emitter, Manager, State, UserAttentionType, WebviewWindow, Window, WindowEvent,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const FILE: &str = "desktop-settings.json";
const CLEAR: &str = "clear-cache";
pub(crate) const HIDDEN: &str = "--hidden";
const TRAY: &str = "genyxo";
pub(crate) const FAILED: &str = "failed";
const MAX_FILE: usize = 48 * 1024 * 1024;
const MAX_WALK: usize = 400_000;
pub(crate) type Reply<T> = Result<T, &'static str>;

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
    pub(crate) talk: bool,
    pub(crate) talk_key: String,
    pub(crate) select: bool,
    pub(crate) select_key: String,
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
            quick_key: keys::ASK_KEYS.into(),
            dictate: false,
            dictate_key: keys::DICTATE_KEYS.into(),
            talk: false,
            talk_key: keys::TALK_KEYS.into(),
            select: false,
            select_key: keys::SELECT_KEYS.into(),
            downloads: None,
            ask_where: false,
            cache_limit: 0,
            words: Vec::new(),
        }
    }
}
impl Prefs {
    fn valid(&self) -> bool {
        let bound = [
            (self.quick, &self.quick_key),
            (self.dictate, &self.dictate_key),
            (self.talk, &self.talk_key),
            (self.select, &self.select_key),
        ];
        bound
            .iter()
            .all(|(_, key)| quick_window::key(key).is_some())
            && bound.iter().enumerate().all(|(index, (on, key))| {
                !on || !bound[..index]
                    .iter()
                    .any(|(other_on, other)| *other_on && other == key)
            })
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
            "quit" => crate::code_terminal::quit(app),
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
    #[cfg(windows)]
    {
        builder = builder.icon(icon::tray());
    }
    #[cfg(target_os = "macos")]
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon_templated(framed(icon));
    }
    builder.build(app).map(|_| ())
}

#[cfg(any(target_os = "macos", test))]
fn framed(icon: &Image<'_>) -> Image<'static> {
    let (width, height) = (icon.width() as usize, icon.height() as usize);
    let edge = width.max(height) / 6;
    let row = (width + 2 * edge) * 4;
    let mut rgba = vec![0; row * (height + 2 * edge)];
    for (line, pixels) in icon.rgba().chunks_exact(width * 4).enumerate() {
        let start = (line + edge) * row + edge * 4;
        rgba[start..start + pixels.len()].copy_from_slice(pixels);
    }
    Image::new_owned(rgba, (width + 2 * edge) as u32, (height + 2 * edge) as u32)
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
            for part in web_cache(folder) {
                let _ = fs::remove_dir_all(part);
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
    startup::listen_for_second_start(app);
    #[cfg(windows)]
    icon::follow_theme(app, TRAY);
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

pub(crate) const STAYS_OPEN: bool = cfg!(target_os = "macos");

fn put_away(window: &Window) {
    if !STAYS_OPEN || !window.is_fullscreen().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    let window = window.clone();
    std::thread::spawn(move || {
        let _ = window.set_fullscreen(false);
        std::thread::sleep(std::time::Duration::from_millis(900));
        let _ = window.hide();
    });
}

pub(crate) fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    let app = window.app_handle();
    let prefs = current(app);
    if window.label() == "main" && (STAYS_OPEN || (prefs.tray && prefs.close_to_tray)) {
        api.prevent_close();
        put_away(window);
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
            if linked(&meta) {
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
    measure(path, &mut { MAX_WALK }).0
}

fn cache_size(folder: &Path) -> (u64, u64) {
    let mut left = MAX_WALK;
    web_cache(folder).iter().fold((0, 0), |sum, part| {
        let found = measure(part, &mut left);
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
    let all = web_cache(folder)
        .iter()
        .chain(&web_local(folder))
        .filter(|part| !part.starts_with(folder))
        .map(|part| measure(part, &mut left))
        .fold(measure(folder, &mut { MAX_WALK }), |sum, found| {
            (sum.0 + found.0, sum.1 + found.1)
        });
    let cache = cache_size(folder);
    let fonts = measure(&folder.join("fonts"), &mut left);
    let local = web_local(folder)
        .iter()
        .map(|part| measure(part, &mut left))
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
    crate::official_web::open_folder(&folder).map_err(|_| FAILED)
}

#[tauri::command]
pub(crate) async fn desktop_restart(app: AppHandle, window: WebviewWindow) -> Reply<()> {
    menu_window::trusted_owner(&window)?;
    startup::restart(&app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_menu_bar_icon_gets_clear_edges() {
        let icon = framed(&Image::new_owned(vec![255; 6 * 6 * 4], 6, 6));
        assert_eq!((icon.width(), icon.height()), (8, 8));
        let solid = icon
            .rgba()
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|dot| dot[3] == 255);
        assert_eq!(solid.count(), 36);
        assert_eq!(&icon.rgba()[..9 * 4], [0; 36]);
        assert_eq!(icon.rgba()[9 * 4 + 3], 255);
    }

    #[test]
    fn saved_settings_are_checked_and_old_files_still_open() {
        let old: Prefs = serde_json::from_str(r#"{"tray":true}"#).unwrap();
        assert!(old.tray && old.valid());
        assert_eq!(old.quick_key, keys::ASK_KEYS);
        let same = Prefs {
            quick: true,
            dictate: true,
            dictate_key: keys::ASK_KEYS.into(),
            ..Prefs::default()
        };
        assert!(!same.valid());
        let taken = Prefs {
            quick: true,
            talk: true,
            talk_key: keys::ASK_KEYS.into(),
            ..Prefs::default()
        };
        assert!(!taken.valid());
        assert!(
            Prefs {
                quick: false,
                ..taken
            }
            .valid()
        );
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
        let home =
            crate::os::files::scratch().join(format!("genyxo-storage-{}", std::process::id()));
        let root = home.join("Library/Application Support/com.genyxo.desktop");
        let cache = web_cache(&root).remove(0);
        fs::create_dir_all(&cache).unwrap();
        fs::create_dir_all(root.join("fonts")).unwrap();
        fs::write(cache.join("a"), [0; 10]).unwrap();
        fs::write(root.join("fonts/b"), [0; 5]).unwrap();
        fs::write(root.join("c.json"), [0; 2]).unwrap();
        let found = storage(&root);
        let bytes: Vec<u64> = found.parts.iter().map(|part| part.bytes).collect();
        assert_eq!(bytes, [10, 5, 0, 2]);
        assert_eq!(free_path(&root, "c.json").unwrap(), root.join("c (1).json"));
        fs::remove_dir_all(home).unwrap();
    }
}
