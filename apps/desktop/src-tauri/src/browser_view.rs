use crate::{
    browser_link::{self, Links, outside},
    browser_rules::{
        Facts, Verdict, clicking, closed_site, may_load, may_open, may_reach, page_file, pressing,
        program, typing, visiting, web_address,
    },
    code_workspace::blocking,
    desktop_prefs,
    menu_folder::{local_path, pick_file},
    os::browser as os,
    packaged_workspace_window,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    collections::HashMap,
    path::{Path, PathBuf},
    rc::Rc,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent, ipc::Response,
};
use tokio::sync::oneshot;
use wry::{
    NewWindowOpener, NewWindowResponse, PageLoadEvent, Rect, WebView, WebViewBuilder,
    dpi::{LogicalPosition, LogicalSize},
};

const EVENT: &str = "desktop:browser";
const DENIED: &str = "denied";
const GONE: &str = "missing";
const FAILED: &str = "failed";
const MAX_TABS: usize = 24;
const AWAY: f64 = 30_000.0;
const PICTURE_WIDTH: f64 = 1_200.0;
const REPLY: Duration = Duration::from_secs(12);
const HEAR: Duration = Duration::from_secs(40);
const SLOW: Duration = Duration::from_secs(20);
type Reply<T> = Result<T, &'static str>;

#[cfg_attr(target_os = "macos", allow(dead_code))]
pub(crate) enum Change {
    Loading(bool),
    Failed(bool),
    Moved,
    Icon(Option<String>),
    Key(&'static str),
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Seen {
    pub(crate) back: bool,
    pub(crate) forward: bool,
}

#[cfg_attr(target_os = "macos", allow(dead_code))]
pub(crate) enum Stroke {
    Hover { x: f64, y: f64 },
    Click { x: f64, y: f64, double: bool },
    Insert { text: String },
    Key { key: String, held: u32 },
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub(crate) struct Area {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
impl Area {
    fn valid(&self) -> bool {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|side| side.is_finite() && side.abs() < 20_000.0)
            && self.width >= 1.0
            && self.height >= 1.0
    }
    fn rect(&self, away: bool) -> Rect {
        Rect {
            position: LogicalPosition::new(if away { -AWAY } else { self.x }, self.y).into(),
            size: LogicalSize::new(self.width, self.height).into(),
        }
    }
}
const FIRST: Area = Area {
    x: 0.0,
    y: 0.0,
    width: 960.0,
    height: 720.0,
};

#[derive(Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Keep {
    #[default]
    Always,
    Quit,
    Tab,
}

#[derive(Clone, Copy, Deserialize)]
pub(crate) struct Spot {
    area: Option<Area>,
    scale: f64,
}

struct Tab {
    view: Rc<WebView>,
    keep: Keep,
    muted: bool,
    scale: f64,
    window: Option<String>,
    title: String,
    loading: bool,
    failed: bool,
    zoom: f64,
    area: Area,
    awake: bool,
}
impl Tab {
    fn size(&self) -> bool {
        self.view.zoom(self.zoom * self.scale).is_ok()
    }
}
thread_local! {
    static TABS: RefCell<HashMap<String, Tab>> = RefCell::new(HashMap::new());
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Download {
    id: u64,
    name: String,
    state: &'static str,
    #[serde(skip)]
    url: String,
    #[serde(skip)]
    path: PathBuf,
}

#[derive(Default)]
pub(crate) struct Browser {
    downloads: Mutex<Vec<Download>>,
    busy: Mutex<Vec<String>>,
    visited: Mutex<Vec<String>>,
    trusted: Mutex<Vec<String>>,
    folders: Mutex<Vec<PathBuf>>,
    opening: tokio::sync::Mutex<()>,
    serial: AtomicU64,
}

fn allowed(window: &WebviewWindow) -> Reply<()> {
    (window.label() == "main" && packaged_workspace_window(window))
        .then_some(())
        .ok_or(DENIED)
}
fn named(tab: &str) -> bool {
    !tab.is_empty()
        && tab.len() <= 40
        && tab
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '-'))
}

fn view(tab: &str) -> Option<Rc<WebView>> {
    TABS.with_borrow(|tabs| tabs.get(tab).map(|tab| tab.view.clone()))
}

fn say(app: &AppHandle, tab: &str, kind: &str, mut more: Value) {
    more["tab"] = json!(tab);
    more["kind"] = json!(kind);
    let _ = app.emit_to("main", EVENT, more);
}

fn tell_page(app: &AppHandle, tab: &str) {
    let Some(page) = TABS.with_borrow(|tabs| {
        let found = tabs.get(tab)?;
        let seen = os::seen(&found.view);
        Some(json!({
            "url": found.view.url().unwrap_or_default(),
            "title": found.title,
            "loading": found.loading,
            "failed": found.failed,
            "back": seen.back,
            "forward": seen.forward,
            "zoom": found.zoom,
            "muted": found.muted,
            "away": found.window.is_some(),
        }))
    }) else {
        return;
    };
    say(app, tab, "page", page);
}

fn change(app: &AppHandle, tab: &str, change: Change) {
    match change {
        Change::Icon(image) => return say(app, tab, "icon", json!({ "image": image })),
        Change::Key(key) => {
            if let Some(view) = view(tab) {
                let _ = view.focus_parent();
            }
            return say(app, tab, "key", json!({ "key": key }));
        }
        Change::Loading(loading) => TABS.with_borrow_mut(|tabs| {
            if let Some(tab) = tabs.get_mut(tab) {
                tab.loading = loading;
                tab.failed &= !loading;
            }
        }),
        Change::Failed(failed) => TABS.with_borrow_mut(|tabs| {
            if let Some(tab) = tabs.get_mut(tab) {
                tab.failed = failed;
                tab.loading = false;
            }
        }),
        Change::Moved => {}
    }
    tell_page(app, tab);
}

fn free_place(folder: &Path, name: &str) -> Option<PathBuf> {
    let clean: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"\/:*?"<>|"#.contains(c) {
                '-'
            } else {
                c
            }
        })
        .take(140)
        .collect();
    let clean = clean.trim_matches([' ', '.']);
    let clean = if clean.is_empty() { "download" } else { clean };
    let plain = Path::new(clean);
    let stem = plain.file_stem()?.to_str()?;
    let end = plain
        .extension()
        .and_then(|end| end.to_str())
        .map_or_else(String::new, |end| format!(".{end}"));
    (0..1_000)
        .map(|index| {
            folder.join(if index == 0 {
                clean.to_owned()
            } else {
                format!("{stem} ({index}){end}")
            })
        })
        .find(|path| !path.exists())
}

fn download_folder(app: &AppHandle) -> Option<PathBuf> {
    desktop_prefs::current(app)
        .downloads
        .map(PathBuf::from)
        .filter(|folder| local_path(folder))
        .or_else(|| app.path().download_dir().ok())
}

fn begin_download(app: &AppHandle, tab: &str, url: String, path: &mut PathBuf) -> bool {
    let state = app.state::<Browser>();
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("download")
        .to_owned();
    let agent = state
        .busy
        .lock()
        .is_ok_and(|busy| busy.iter().any(|item| item == tab));
    if agent && program(&name) {
        say(app, tab, "refused", json!({ "name": name }));
        return false;
    }
    let Some(target) = download_folder(app).and_then(|folder| free_place(&folder, &name)) else {
        return false;
    };
    path.clone_from(&target);
    let entry = Download {
        id: state.serial.fetch_add(1, Ordering::Relaxed) + 1,
        name: target
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(&name)
            .to_owned(),
        state: "running",
        url,
        path: target,
    };
    say(app, tab, "download", json!({ "file": entry }));
    if let Ok(mut list) = state.downloads.lock() {
        list.push(entry);
        let extra = list.len().saturating_sub(100);
        list.drain(..extra);
    }
    true
}

fn end_download(app: &AppHandle, tab: &str, url: &str, path: Option<&Path>, fine: bool) {
    let state = app.state::<Browser>();
    let ended = state.downloads.lock().ok().and_then(|mut list| {
        let entry = list.iter_mut().rev().find(|entry| {
            entry.state == "running" && path.map_or(entry.url == url, |path| entry.path == path)
        })?;
        entry.state = if fine { "done" } else { "failed" };
        Some(entry.clone())
    });
    if let Some(entry) = ended {
        say(app, tab, "download", json!({ "file": entry }));
    }
}

fn build(
    app: &AppHandle,
    tab: &str,
    url: Option<&str>,
    opener: Option<NewWindowOpener>,
    keep: Keep,
) -> Option<Rc<WebView>> {
    let main = app.get_webview_window("main")?;
    let folder = app.path().app_local_data_dir().ok()?.join("browser");
    let mut context = os::context(folder);
    let fresh = opener.is_some();
    let (on_move, on_reach) = (app.clone(), app.clone());
    let [on_title, on_open, on_start, on_end, on_load, on_change] =
        std::array::from_fn(|_| (app.clone(), tab.to_owned()));
    let builder = WebViewBuilder::new_with_web_context(&mut context)
        .with_bounds(FIRST.rect(true))
        .with_focused(false)
        .with_background_color((255, 255, 255, 255))
        .with_hotkeys_zoom(true)
        .with_back_forward_navigation_gestures(true)
        .with_accept_first_mouse(true)
        .with_clipboard(false)
        .with_devtools(true)
        .with_navigation_handler(move |url| {
            may_load(&url)
                || on_move
                    .state::<Browser>()
                    .folders
                    .lock()
                    .is_ok_and(|folders| may_open(&url, &folders))
        })
        .with_document_title_changed_handler(move |title| {
            let (app, tab) = &on_title;
            let window = TABS.with_borrow_mut(|tabs| {
                let found = tabs.get_mut(tab)?;
                found.title = title.chars().take(300).collect();
                found.window.clone()
            });
            if let Some(own) = window.and_then(|name| app.get_webview_window(&name)) {
                let _ = own.set_title(&title);
            }
            tell_page(app, tab);
        })
        .with_on_page_load_handler(move |event, _| {
            if !os::TRUSTED {
                let (app, tab) = &on_load;
                change(
                    app,
                    tab,
                    Change::Loading(matches!(event, PageLoadEvent::Started)),
                );
            }
        })
        .with_new_window_req_handler(move |url, features| {
            let (app, from) = &on_open;
            if !may_load(&url) || TABS.with_borrow(HashMap::len) >= MAX_TABS {
                return NewWindowResponse::Deny;
            }
            let state = app.state::<Browser>();
            let number = state.serial.fetch_add(1, Ordering::Relaxed) + 1;
            let id = format!("browser:p{number}");
            let keep = TABS.with_borrow(|tabs| tabs.get(from).map_or(keep, |tab| tab.keep));
            match build(app, &id, None, Some(features.opener), keep) {
                Some(view) => {
                    say(app, from, "opened", json!({ "opened": id, "url": url }));
                    os::answer(&view)
                }
                None => NewWindowResponse::Deny,
            }
        })
        .with_download_started_handler(move |url, path| {
            begin_download(&on_start.0, &on_start.1, url, path)
        })
        .with_download_completed_handler(move |url, path, fine| {
            end_download(&on_end.0, &on_end.1, &url, path.as_deref(), fine);
        });
    let builder = os::dress(builder, opener, keep, tab);
    let builder = match url {
        Some(url) => builder.with_url(url),
        None if fresh => builder,
        None => builder.with_url("about:blank"),
    };
    let view = Rc::new(builder.build_as_child(&main).ok()?);
    let (app, name) = on_change;
    os::watch(&view, Rc::new(move |news| change(&app, &name, news))).ok()?;
    os::guard(
        &view,
        Rc::new(move |page, target| {
            on_reach
                .state::<Browser>()
                .trusted
                .lock()
                .is_ok_and(|trusted| may_reach(page, target, &trusted))
        }),
    )
    .ok()?;
    TABS.with_borrow_mut(|tabs| {
        tabs.insert(
            tab.to_owned(),
            Tab {
                view: view.clone(),
                keep,
                muted: false,
                scale: 1.0,
                window: None,
                title: String::new(),
                loading: url.is_some(),
                failed: false,
                zoom: 1.0,
                area: FIRST,
                awake: true,
            },
        );
    });
    Some(view)
}

pub(crate) fn close_all(app: &AppHandle) {
    let gone = TABS.with_borrow_mut(std::mem::take);
    for tab in gone.into_values() {
        end(app, tab);
    }
}

fn end(app: &AppHandle, tab: Tab) {
    let window = tab.window.clone();
    drop(tab);
    if let Some(window) = window.and_then(|name| app.get_webview_window(&name)) {
        let _ = window.destroy();
    }
}

async fn on_main<T: Send + 'static>(
    app: &AppHandle,
    limit: Duration,
    work: impl FnOnce(oneshot::Sender<T>) + Send + 'static,
) -> Reply<T> {
    let (tell, told) = oneshot::channel();
    app.run_on_main_thread(move || work(tell))
        .map_err(|_| FAILED)?;
    tokio::time::timeout(limit, told)
        .await
        .map_err(|_| "slow")?
        .map_err(|_| GONE)
}

async fn with_view<T: Send + 'static>(
    app: &AppHandle,
    tab: &str,
    limit: Duration,
    work: impl FnOnce(&WebView, oneshot::Sender<T>) + Send + 'static,
) -> Reply<T> {
    let tab = tab.to_owned();
    on_main(app, limit, move |tell| {
        if let Some(view) = view(&tab) {
            work(&view, tell);
        }
    })
    .await
}

fn helper(app: &AppHandle) -> Reply<String> {
    app.asset_resolver()
        .get("page/agent.js".into())
        .and_then(|asset| String::from_utf8(asset.bytes().to_vec()).ok())
        .ok_or(FAILED)
}

async fn evaluate(app: &AppHandle, tab: &str, source: String, limit: Duration) -> Reply<String> {
    with_view(app, tab, limit, move |view, tell| {
        os::run(
            view,
            &source,
            Box::new(move |text| {
                if let Some(text) = text {
                    let _ = tell.send(text);
                }
            }),
        );
    })
    .await
}

async fn page(
    app: &AppHandle,
    tab: &str,
    name: &'static str,
    input: &Value,
    limit: Duration,
) -> Reply<Value> {
    if outside(tab) {
        let input = json!({ "name": name, "input": input });
        return browser_link::ask(app, tab, "page", input, limit).await;
    }
    let call = format!(
        "if(!globalThis.genyxoPage)return 'absent';return JSON.stringify((await globalThis.genyxoPage.{name}({input}))??null)"
    );
    let mut text = evaluate(app, tab, call.clone(), limit).await?;
    if text == "absent" {
        let source = helper(app)?;
        evaluate(app, tab, format!("{source}\n;return 'ready'"), REPLY).await?;
        text = evaluate(app, tab, call, limit).await?;
    }
    serde_json::from_str(&text).map_err(|_| FAILED)
}

async fn address(app: &AppHandle, tab: &str) -> Reply<String> {
    if outside(tab) {
        let at = browser_link::ask(app, tab, "address", Value::Null, REPLY).await?;
        return Ok(at.as_str().unwrap_or_default().to_owned());
    }
    with_view(app, tab, REPLY, current_url(app)).await
}

async fn load(app: &AppHandle, tab: &str, url: &Url) -> Reply<bool> {
    let target = url.to_string();
    if outside(tab) {
        let input = json!({ "url": target });
        return browser_link::ask(app, tab, "load", input, REPLY)
            .await
            .map(|_| true);
    }
    with_view(app, tab, REPLY, move |view, tell| {
        let _ = tell.send(view.load_url(&target).is_ok());
    })
    .await
}

fn current_url(app: &AppHandle) -> impl FnOnce(&WebView, oneshot::Sender<String>) + Send + use<> {
    let _ = app;
    |view, tell| {
        let _ = tell.send(view.url().unwrap_or_default());
    }
}

#[tauri::command]
pub(crate) async fn desktop_browser_open(
    app: AppHandle,
    window: WebviewWindow,
    browser: State<'_, Browser>,
    tab: String,
    url: Option<String>,
    keep: Keep,
) -> Reply<()> {
    allowed(&window)?;
    if !named(&tab) {
        return Err("invalid");
    }
    let url = match url {
        Some(url) => Some(web_address(&url).ok_or("invalid")?.to_string()),
        None => None,
    };
    let _turn = browser.opening.lock().await;
    let handle = app.clone();
    on_main(&app, SLOW, move |tell| {
        let fits = TABS.with_borrow(|tabs| tabs.len() < MAX_TABS && !tabs.contains_key(&tab));
        let built = fits
            .then(|| build(&handle, &tab, url.as_deref(), None, keep))
            .flatten()
            .is_some();
        if built {
            tell_page(&handle, &tab);
        }
        let _ = tell.send(built.then_some(()).ok_or(FAILED));
    })
    .await?
}

#[tauri::command]
pub(crate) async fn desktop_browser_close(
    app: AppHandle,
    window: WebviewWindow,
    tab: Option<String>,
    rest: Option<bool>,
) -> Reply<bool> {
    allowed(&window)?;
    let handle = app.clone();
    on_main(&app, SLOW, move |tell| {
        if rest == Some(true)
            && tab
                .as_deref()
                .and_then(view)
                .is_none_or(|view| os::sounds(&view))
        {
            let _ = tell.send(false);
            return;
        }
        match tab {
            Some(tab) if outside(&tab) => {
                tauri::async_runtime::spawn(async move {
                    let _ = browser_link::ask(&handle, &tab, "close", Value::Null, REPLY).await;
                });
            }
            Some(tab) => {
                if let Some(tab) = TABS.with_borrow_mut(|tabs| tabs.remove(&tab)) {
                    end(&handle, tab);
                }
            }
            None => close_all(&handle),
        }
        let _ = tell.send(true);
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_browser_place(
    app: AppHandle,
    window: WebviewWindow,
    browser: State<'_, Browser>,
    spots: HashMap<String, Spot>,
    busy: Vec<String>,
) -> Reply<()> {
    allowed(&window)?;
    if spots.values().any(|spot| {
        !(0.05..=2.0).contains(&spot.scale) || spot.area.is_some_and(|area| !area.valid())
    }) {
        return Err("invalid");
    }
    browser.busy.lock().map_err(|_| FAILED)?.clone_from(&busy);
    on_main(&app, REPLY, move |tell| {
        TABS.with_borrow_mut(|tabs| {
            for (id, found) in tabs.iter_mut() {
                if found.window.is_some() {
                    continue;
                }
                let spot = spots.get(id);
                let area = spot.and_then(|spot| spot.area);
                if let Some(area) = area {
                    found.area = area;
                }
                let awake = spot.is_some() || busy.contains(id);
                if awake {
                    let _ = found.view.set_bounds(found.area.rect(area.is_none()));
                }
                if let Some(scale) = spot.map(|spot| spot.scale)
                    && (scale - found.scale).abs() > 0.001
                {
                    found.scale = scale;
                    found.size();
                }
                if awake != found.awake {
                    found.awake = awake;
                    let _ = found.view.set_visible(awake);
                }
            }
        });
        let _ = tell.send(());
    })
    .await
}

#[derive(Deserialize)]
#[serde(tag = "step", rename_all = "lowercase", deny_unknown_fields)]
pub(crate) enum Go {
    Load { url: String },
    Back,
    Forward,
    Reload,
    Stop,
    Print,
    Focus,
    Zoom { factor: f64 },
    Mute { on: bool },
}

#[tauri::command]
pub(crate) async fn desktop_browser_go(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
    go: Go,
) -> Reply<()> {
    allowed(&window)?;
    let target = match &go {
        Go::Load { url } => Some(web_address(url).ok_or("invalid")?.to_string()),
        Go::Zoom { factor } if !(0.25..=5.0).contains(factor) => return Err("invalid"),
        _ => None,
    };
    if outside(&tab) {
        let step = match go {
            Go::Load { .. } => {
                let url = target.as_deref().and_then(web_address).ok_or("invalid")?;
                return load(&app, &tab, &url).await.map(|_| ());
            }
            Go::Back => "back",
            Go::Forward => "forward",
            Go::Reload => "reload",
            Go::Focus => "focus",
            _ => return Err("invalid"),
        };
        return browser_link::ask(&app, &tab, step, Value::Null, REPLY)
            .await
            .map(|_| ());
    }
    let handle = app.clone();
    let id = tab.clone();
    with_view(&app, &tab, REPLY, move |view, tell| {
        let done = match go {
            Go::Load { .. } => target.is_some_and(|url| view.load_url(&url).is_ok()),
            Go::Back => {
                os::back(view);
                true
            }
            Go::Forward => {
                os::forward(view);
                true
            }
            Go::Reload => view.reload().is_ok(),
            Go::Stop => {
                os::halt(view);
                true
            }
            Go::Print => view.print().is_ok(),
            Go::Focus => view.focus().is_ok(),
            Go::Zoom { factor } => {
                let done = TABS.with_borrow_mut(|tabs| {
                    tabs.get_mut(&id).is_some_and(|found| {
                        found.zoom = factor;
                        found.size()
                    })
                });
                tell_page(&handle, &id);
                done
            }
            Go::Mute { on } => {
                let done = os::mute(view, on);
                TABS.with_borrow_mut(|tabs| {
                    if let Some(found) = tabs.get_mut(&id) {
                        found.muted = on && done;
                    }
                });
                tell_page(&handle, &id);
                done
            }
        };
        let _ = tell.send(done);
    })
    .await?
    .then_some(())
    .ok_or(FAILED)
}

async fn picture(app: &AppHandle, tab: &str, small: bool) -> Reply<Vec<u8>> {
    if outside(tab) {
        let taken = browser_link::ask(app, tab, "picture", Value::Null, SLOW).await?;
        return STANDARD
            .decode(taken.as_str().unwrap_or_default())
            .map_err(|_| FAILED);
    }
    let scale = window_scale(app);
    let id = tab.to_owned();
    with_view(app, tab, REPLY, move |view, tell| {
        let width = TABS.with_borrow(|tabs| tabs.get(&id).map_or(960.0, |tab| tab.area.width));
        let shrink = small.then(|| (PICTURE_WIDTH / (width * scale)).min(1.0));
        os::picture(
            view,
            shrink,
            Box::new(move |bytes| {
                if let Some(bytes) = bytes {
                    let _ = tell.send(bytes);
                }
            }),
        );
    })
    .await
}

fn window_scale(app: &AppHandle) -> f64 {
    app.get_webview_window("main")
        .and_then(|window| window.scale_factor().ok())
        .unwrap_or(1.0)
}

#[tauri::command]
pub(crate) async fn desktop_browser_picture(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
    agent: bool,
) -> Reply<Response> {
    allowed(&window)?;
    if agent {
        page(&app, &tab, "veil", &json!(true), REPLY).await?;
    }
    let taken = picture(&app, &tab, agent).await;
    if agent {
        let _ = page(&app, &tab, "veil", &json!(false), REPLY).await;
    }
    taken.map(Response::new)
}

#[tauri::command]
pub(crate) async fn desktop_browser_find(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
    text: String,
    back: bool,
) -> Reply<Value> {
    allowed(&window)?;
    if text.len() > 400 {
        return Err("invalid");
    }
    let input = json!({ "text": text, "back": back });
    page(&app, &tab, "find", &input, REPLY).await
}

#[tauri::command]
pub(crate) async fn desktop_browser_look(
    app: AppHandle,
    window: WebviewWindow,
    browser: State<'_, Browser>,
    tab: String,
    from: u32,
) -> Reply<Value> {
    allowed(&window)?;
    look(&app, &browser, &tab, from).await
}

pub(crate) async fn look(app: &AppHandle, browser: &Browser, tab: &str, from: u32) -> Reply<Value> {
    let at = address(app, tab).await?;
    let Some(url) = web_address(&at) else {
        return Ok(json!({ "empty": true }));
    };
    if closed_site(&url) {
        return Err("closed");
    }
    if let (Some(host), Ok(mut visited)) = (url.host_str(), browser.visited.lock())
        && !visited.iter().any(|seen| seen == host)
    {
        visited.push(host.to_owned());
    }
    page(app, tab, "look", &json!({ "from": from }), SLOW).await
}

#[tauri::command]
pub(crate) async fn desktop_browser_show(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
    state: Value,
) -> Reply<()> {
    allowed(&window)?;
    if state.to_string().len() > 4_000 {
        return Err("invalid");
    }
    page(&app, &tab, "show", &state, REPLY).await.map(|_| ())
}

#[tauri::command]
pub(crate) async fn desktop_browser_hear(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
) -> Reply<Value> {
    allowed(&window)?;
    page(&app, &tab, "hear", &Value::Null, HEAR).await
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Way {
    Up,
    Down,
    Top,
    Bottom,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "tool",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum Act {
    Open {
        url: String,
    },
    Click {
        #[serde(default)]
        item: Option<u32>,
        #[serde(default)]
        x: Option<f64>,
        #[serde(default)]
        y: Option<f64>,
        #[serde(default)]
        double: bool,
    },
    Hover {
        item: u32,
    },
    Type {
        item: u32,
        text: String,
        #[serde(default)]
        add: bool,
        #[serde(default)]
        submit: bool,
    },
    Select {
        item: u32,
        option: String,
    },
    Press {
        key: String,
        #[serde(default)]
        shift: bool,
    },
    Scroll {
        #[serde(default)]
        item: Option<u32>,
        way: Way,
    },
    Wait {
        #[serde(default)]
        text: String,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Terms {
    note: String,
    risk: bool,
    approved: bool,
}

#[derive(Debug, Serialize)]
pub(crate) struct Done {
    state: &'static str,
    note: String,
}
fn done(state: &'static str, note: impl Into<String>) -> Done {
    Done {
        state,
        note: note.into(),
    }
}

fn verdict(verdict: Verdict, approved: bool) -> Option<Done> {
    match verdict {
        Verdict::Go => None,
        Verdict::Ask(_) if approved => None,
        Verdict::Ask(what) => Some(done("ask", what)),
        Verdict::Person(why) => Some(done("person", why)),
        Verdict::No(why) => Some(done("failed", why)),
    }
}

fn code_of(key: &str) -> Option<(String, u32, Option<&'static str>)> {
    Some(match key {
        "Enter" => ("Enter".into(), 13, Some("\r")),
        "Tab" => ("Tab".into(), 9, None),
        "Escape" => ("Escape".into(), 27, None),
        "Backspace" => ("Backspace".into(), 8, None),
        "Delete" => ("Delete".into(), 46, None),
        " " => ("Space".into(), 32, Some(" ")),
        "ArrowLeft" => (key.into(), 37, None),
        "ArrowUp" => (key.into(), 38, None),
        "ArrowRight" => (key.into(), 39, None),
        "ArrowDown" => (key.into(), 40, None),
        "Home" => (key.into(), 36, None),
        "End" => (key.into(), 35, None),
        "PageUp" => (key.into(), 33, None),
        "PageDown" => (key.into(), 34, None),
        "a" => ("KeyA".into(), 65, None),
        _ => return None,
    })
}

pub(crate) fn strokes(stroke: &Stroke) -> Option<Vec<(&'static str, Value)>> {
    let mouse = |kind: &str, x: f64, y: f64, clicks: u32| {
        (
            "Input.dispatchMouseEvent",
            json!({
                "type": kind,
                "x": x,
                "y": y,
                "button": if clicks == 0 { "none" } else { "left" },
                "buttons": u32::from(kind == "mousePressed"),
                "clickCount": clicks,
            }),
        )
    };
    Some(match stroke {
        Stroke::Hover { x, y } => vec![mouse("mouseMoved", *x, *y, 0)],
        Stroke::Click { x, y, double } => {
            let mut steps = vec![
                mouse("mouseMoved", *x, *y, 0),
                mouse("mousePressed", *x, *y, 1),
                mouse("mouseReleased", *x, *y, 1),
            ];
            if *double {
                steps.push(mouse("mousePressed", *x, *y, 2));
                steps.push(mouse("mouseReleased", *x, *y, 2));
            }
            steps
        }
        Stroke::Insert { text } => vec![("Input.insertText", json!({ "text": text }))],
        Stroke::Key { key, held } => {
            let (code, number, text) = code_of(key)?;
            let event = |kind: &str| {
                let mut input = json!({
                    "type": kind,
                    "key": key,
                    "code": code,
                    "windowsVirtualKeyCode": number,
                    "nativeVirtualKeyCode": number,
                    "modifiers": held,
                });
                if let (Some(text), "keyDown") = (text, kind) {
                    input["text"] = json!(text);
                }
                ("Input.dispatchKeyEvent", input)
            };
            vec![
                event(if text.is_some() {
                    "keyDown"
                } else {
                    "rawKeyDown"
                }),
                event("keyUp"),
            ]
        }
    })
}

struct Hand<'a> {
    app: &'a AppHandle,
    tab: &'a str,
    real: bool,
}
impl Hand<'_> {
    async fn call(&self, name: &'static str, input: Value) -> Reply<Value> {
        page(self.app, self.tab, name, &input, SLOW).await
    }
    async fn aim(&self, input: Value) -> Reply<Facts> {
        serde_json::from_value(self.call("aim", input).await?).map_err(|_| FAILED)
    }
    async fn strike(&self, stroke: Stroke) -> Reply<()> {
        if outside(self.tab) {
            let steps = strokes(&stroke).ok_or(FAILED)?;
            return browser_link::ask(self.app, self.tab, "strike", json!(steps), SLOW)
                .await
                .map(|_| ());
        }
        with_view(self.app, self.tab, REPLY, move |view, tell| {
            os::strike(
                view,
                &stroke,
                Box::new(move |done| {
                    if done.is_some() {
                        let _ = tell.send(());
                    }
                }),
            );
        })
        .await
    }
    async fn click(&self, facts: &Facts, double: bool) -> Reply<()> {
        self.call("tap", json!({ "real": self.real, "double": double }))
            .await?;
        if self.real {
            self.strike(Stroke::Click {
                x: facts.x,
                y: facts.y,
                double,
            })
            .await?;
        }
        Ok(())
    }
    async fn key(&self, key: &str, held: u32) -> Reply<()> {
        self.call(
            "key",
            json!({ "real": self.real, "key": key, "shift": held == 8 }),
        )
        .await?;
        if self.real {
            self.strike(Stroke::Key {
                key: key.to_owned(),
                held,
            })
            .await?;
        }
        Ok(())
    }
    async fn settle(&self) {
        let _ = page(self.app, self.tab, "settle", &Value::Null, SLOW).await;
    }
}

fn missing(facts: &Facts) -> Option<Done> {
    if !facts.found {
        return Some(done("failed", "no such element, look at the page again"));
    }
    if facts.disabled {
        return Some(done("failed", "the element is disabled"));
    }
    (!facts.covered.is_empty()).then(|| done("failed", format!("covered by {}", facts.covered)))
}

const KEYS: [&str; 15] = [
    "Enter",
    "Tab",
    "Escape",
    "Backspace",
    "Delete",
    " ",
    "ArrowLeft",
    "ArrowUp",
    "ArrowRight",
    "ArrowDown",
    "Home",
    "End",
    "PageUp",
    "PageDown",
    "a",
];

#[tauri::command]
pub(crate) async fn desktop_browser_act(
    app: AppHandle,
    window: WebviewWindow,
    browser: State<'_, Browser>,
    tab: String,
    act: Act,
    terms: Terms,
) -> Reply<Done> {
    allowed(&window)?;
    act_on(&app, &browser, &tab, act, terms).await
}

pub(crate) async fn act_on(
    app: &AppHandle,
    browser: &Browser,
    tab: &str,
    act: Act,
    terms: Terms,
) -> Reply<Done> {
    let held = if outside(tab) {
        app.state::<Links>().holds(tab)
    } else {
        let busy = browser.busy.lock().map_err(|_| FAILED)?;
        busy.iter().any(|item| item == tab)
    };
    if !held {
        return Err("stopped");
    }
    let Terms {
        note,
        risk,
        approved,
    } = terms;
    let note: String = note.chars().take(200).collect();
    let at = address(app, tab).await?;
    if let Act::Open { url } = &act {
        let Some(url) = web_address(url) else {
            return Ok(done("failed", "only http and https addresses open"));
        };
        let known = browser.visited.lock().map_err(|_| FAILED)?.clone();
        if let Some(stop) = verdict(visiting(&url, &known), approved) {
            return Ok(stop);
        }
        load(app, tab, &url).await?;
        tokio::time::sleep(Duration::from_millis(250)).await;
        let hand = Hand {
            app,
            tab,
            real: false,
        };
        hand.settle().await;
        return Ok(done("done", ""));
    }
    if web_address(&at).is_none_or(|url| crate::browser_rules::closed_site(&url)) {
        return Ok(done("person", "closed"));
    }
    let real = if outside(tab) {
        browser_link::ask(app, tab, "ready", Value::Null, REPLY).await? == json!(true)
    } else {
        os::TRUSTED
    };
    let hand = Hand { app, tab, real };
    let result = work(&hand, act, &note, risk, approved).await?;
    if result.state == "done" {
        hand.settle().await;
    }
    Ok(result)
}

async fn work(hand: &Hand<'_>, act: Act, note: &str, risk: bool, approved: bool) -> Reply<Done> {
    match act {
        Act::Open { .. } => Err(FAILED),
        Act::Click { item, x, y, double } => {
            let facts = hand
                .aim(json!({ "item": item, "x": x, "y": y, "note": note }))
                .await?;
            if let Some(stop) =
                missing(&facts).or_else(|| verdict(clicking(&facts, risk, note), approved))
            {
                return Ok(stop);
            }
            hand.click(&facts, double).await?;
            Ok(done("done", facts.name))
        }
        Act::Hover { item } => {
            let facts = hand.aim(json!({ "item": item, "note": note })).await?;
            if let Some(stop) = missing(&facts) {
                return Ok(stop);
            }
            if hand.real {
                hand.strike(Stroke::Hover {
                    x: facts.x,
                    y: facts.y,
                })
                .await?;
            }
            Ok(done("done", facts.name))
        }
        Act::Type {
            item,
            text,
            add,
            submit,
        } => {
            let facts = hand.aim(json!({ "item": item, "note": note })).await?;
            let mut gate = missing(&facts).or_else(|| verdict(typing(&facts, &text), approved));
            if submit && gate.is_none() {
                gate = verdict(pressing("Enter", &facts, risk, note), approved).map(|stop| {
                    if stop.state == "ask" {
                        done("ask", format!("{note}\n{text}").trim())
                    } else {
                        stop
                    }
                });
            }
            if let Some(stop) = gate {
                return Ok(stop);
            }
            hand.click(&facts, false).await?;
            let real = hand.real && !matches!(facts.kind.as_str(), "date" | "time" | "color");
            let ready = hand
                .call(
                    "ready",
                    json!({ "item": item, "add": add, "clear": text.is_empty() }),
                )
                .await?;
            if ready != json!(true) {
                return Ok(done("failed", "the field did not take the focus"));
            }
            for part in pieces(&text) {
                if real {
                    hand.strike(Stroke::Insert { text: part }).await?;
                } else {
                    hand.call("insert", json!({ "item": item, "text": part }))
                        .await?;
                }
                tokio::time::sleep(Duration::from_millis(28)).await;
            }
            if submit {
                hand.key("Enter", 0).await?;
            }
            Ok(done("done", facts.name))
        }
        Act::Select { item, option } => {
            let facts = hand.aim(json!({ "item": item, "note": note })).await?;
            if let Some(stop) = missing(&facts) {
                return Ok(stop);
            }
            let chosen = hand
                .call("select", json!({ "item": item, "option": option }))
                .await?;
            Ok(match chosen.as_str() {
                Some(chosen) => done("done", chosen),
                None => done("failed", "no such option"),
            })
        }
        Act::Press { key, shift } => {
            if !KEYS.contains(&key.as_str()) || key == "a" {
                return Ok(done("failed", "this key is not supported"));
            }
            let facts: Facts = serde_json::from_value(hand.call("focused", Value::Null).await?)
                .map_err(|_| FAILED)?;
            if let Some(stop) = verdict(pressing(&key, &facts, risk, note), approved) {
                return Ok(stop);
            }
            hand.key(&key, if shift { 8 } else { 0 }).await?;
            Ok(done("done", key))
        }
        Act::Scroll { item, way } => {
            let way = match way {
                Way::Up => "up",
                Way::Down => "down",
                Way::Top => "top",
                Way::Bottom => "bottom",
            };
            let moved = hand
                .call("scroll", json!({ "item": item, "way": way, "note": note }))
                .await?;
            Ok(done(
                "done",
                if moved == json!(true) {
                    ""
                } else {
                    "nothing more to scroll"
                },
            ))
        }
        Act::Wait { text } => {
            let seen = hand.call("wait", json!({ "text": text })).await?;
            Ok(if seen == json!(true) {
                done("done", "")
            } else {
                done("failed", "it did not appear")
            })
        }
    }
}

fn pieces(text: &str) -> Vec<String> {
    let signs: Vec<char> = text.chars().collect();
    let size = signs.len().div_ceil(24).max(1);
    if signs.len() > 160 {
        return vec![text.to_owned()];
    }
    signs
        .chunks(size)
        .map(|part| part.iter().collect())
        .collect()
}

#[tauri::command]
pub(crate) async fn desktop_browser_site(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
) -> Reply<Value> {
    allowed(&window)?;
    let cookies = with_view(&app, &tab, REPLY, |view, tell| {
        let count = view
            .url()
            .ok()
            .and_then(|url| view.cookies_for_url(&url).ok())
            .map_or(0, |list| list.len());
        let _ = tell.send(count);
    })
    .await?;
    let permits = with_view(&app, &tab, REPLY, |view, tell| {
        os::permits(
            view,
            Box::new(move |list| {
                let _ = tell.send(list);
            }),
        );
    })
    .await?;
    Ok(json!({ "cookies": cookies, "permits": permits }))
}

#[tauri::command]
pub(crate) async fn desktop_browser_permit(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
    origin: String,
    kind: String,
    allow: Option<bool>,
) -> Reply<()> {
    allowed(&window)?;
    let origin = web_address(&origin)
        .ok_or("invalid")?
        .origin()
        .ascii_serialization();
    with_view(&app, &tab, REPLY, move |view, tell| {
        os::permit(
            view,
            &origin,
            &kind,
            allow,
            Box::new(move |done| {
                let _ = tell.send(done);
            }),
        );
    })
    .await?
    .ok_or(FAILED)
}

#[tauri::command]
pub(crate) fn desktop_browser_trust(
    window: WebviewWindow,
    browser: State<'_, Browser>,
    hosts: Vec<String>,
) -> Reply<()> {
    allowed(&window)?;
    if hosts.len() > 400 || hosts.iter().any(|host| host.len() > 253) {
        return Err("invalid");
    }
    *browser.trusted.lock().map_err(|_| FAILED)? = hosts;
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_browser_file(
    app: AppHandle,
    window: WebviewWindow,
    browser: State<'_, Browser>,
    tab: String,
) -> Reply<bool> {
    allowed(&window)?;
    let Some(file) = pick_file(&window).await? else {
        return Ok(false);
    };
    if !page_file(&file) {
        return Err("kind");
    }
    let url = Url::from_file_path(&file).map_err(|()| "kind")?;
    let folder = file.parent().ok_or("kind")?.to_path_buf();
    if !may_open(url.as_str(), std::slice::from_ref(&folder)) {
        return Err("kind");
    }
    browser.folders.lock().map_err(|_| FAILED)?.push(folder);
    with_view(&app, &tab, REPLY, move |view, tell| {
        let _ = tell.send(view.load_url(url.as_str()).is_ok());
    })
    .await
}

fn come_home(app: &AppHandle, tab: &str) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let home = TABS.with_borrow_mut(|tabs| {
        let found = tabs.get_mut(tab)?;
        let window = found.window.take()?;
        os::house(&found.view, &main);
        found.area = FIRST;
        let _ = found.view.set_bounds(FIRST.rect(true));
        Some(window)
    });
    if home.is_some() {
        tell_page(app, tab);
    }
}

fn fill(window: &WebviewWindow, tab: &str) {
    let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else {
        return;
    };
    let size = size.to_logical::<f64>(scale);
    let area = Area {
        x: 0.0,
        y: 0.0,
        width: size.width,
        height: size.height,
    };
    if !area.valid() {
        return;
    }
    TABS.with_borrow_mut(|tabs| {
        if let Some(found) = tabs.get_mut(tab).filter(|found| found.window.is_some()) {
            found.area = area;
            let _ = found.view.set_bounds(area.rect(false));
        }
    });
}

#[tauri::command]
pub(crate) async fn desktop_browser_window(
    app: AppHandle,
    window: WebviewWindow,
    browser: State<'_, Browser>,
    tab: String,
    away: bool,
) -> Reply<()> {
    allowed(&window)?;
    let id = tab.clone();
    let (title, known) = on_main(&app, REPLY, move |tell| {
        let facts = TABS.with_borrow(|tabs| {
            tabs.get(&id)
                .map(|found| (found.title.clone(), found.window.clone()))
        });
        if let Some(facts) = facts {
            let _ = tell.send(facts);
        }
    })
    .await?;
    if !away {
        let handle = app.clone();
        on_main(&app, REPLY, move |tell| {
            come_home(&handle, &tab);
            let _ = tell.send(());
        })
        .await?;
        if let Some(own) = known.and_then(|name| app.get_webview_window(&name)) {
            own.destroy().map_err(|_| FAILED)?;
        }
        return Ok(());
    }
    if let Some(own) = known.and_then(|name| app.get_webview_window(&name)) {
        return own.set_focus().map_err(|_| FAILED);
    }
    let name = format!(
        "page-{}",
        browser.serial.fetch_add(1, Ordering::Relaxed) + 1
    );
    let blank = Url::parse("about:blank").map_err(|_| FAILED)?;
    let own = WebviewWindowBuilder::new(&app, &name, WebviewUrl::External(blank))
        .title(if title.is_empty() { "Genyxo" } else { &title })
        .inner_size(1_120.0, 780.0)
        .min_inner_size(360.0, 320.0)
        .on_navigation(|url| url.as_str() == "about:blank")
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build()
        .map_err(|_| FAILED)?;
    let (handle, frame, id) = (app.clone(), own.clone(), tab.clone());
    own.on_window_event(move |event| match event {
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => fill(&frame, &id),
        WindowEvent::CloseRequested { .. } => come_home(&handle, &id),
        _ => {}
    });
    let (handle, frame) = (app.clone(), own.clone());
    let moved = on_main(&app, REPLY, move |tell| {
        let moved = TABS.with_borrow_mut(|tabs| {
            tabs.get_mut(&tab).is_some_and(|found| {
                if !os::house(&found.view, &frame) {
                    return false;
                }
                found.window = Some(name);
                found.scale = 1.0;
                found.size();
                found.awake = true;
                let _ = found.view.set_visible(true);
                true
            })
        });
        if moved {
            fill(&frame, &tab);
            tell_page(&handle, &tab);
        }
        let _ = tell.send(moved);
    })
    .await?;
    if !moved {
        let _ = own.destroy();
        return Err(FAILED);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_browser_mark(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
    input: Value,
) -> Reply<Value> {
    allowed(&window)?;
    if input.to_string().len() > 20_000 {
        return Err("invalid");
    }
    let at = with_view(&app, &tab, REPLY, current_url(&app)).await?;
    if input["do"] != "off" && web_address(&at).is_some_and(|url| closed_site(&url)) {
        return Err("closed");
    }
    let limit = if input["do"] == "wait" { HEAR } else { REPLY };
    if input["do"] != "pack" {
        return page(&app, &tab, "mark", &input, limit).await;
    }
    let mut pack = page(&app, &tab, "mark", &input, limit).await?;
    let probe = pack["probe"].take();
    let parts = with_view(&app, &tab, REPLY, move |view, tell| {
        os::read(
            view,
            &format!("({})()", probe.as_str().unwrap_or("()=>'[]'")),
            Box::new(move |text| {
                let _ = tell.send(text);
            }),
        );
    })
    .await
    .ok()
    .flatten()
    .filter(|text| text.len() < 20_000)
    .and_then(|text| serde_json::from_str::<Value>(&text).ok());
    pack["parts"] = parts.unwrap_or(Value::Null);
    page(&app, &tab, "mark", &json!({ "do": "packed" }), REPLY).await?;
    Ok(pack)
}

#[tauri::command]
pub(crate) async fn desktop_browser_forget(
    app: AppHandle,
    window: WebviewWindow,
    tab: String,
    everything: bool,
) -> Reply<()> {
    allowed(&window)?;
    let at = with_view(&app, &tab, REPLY, current_url(&app)).await?;
    let origin = web_address(&at).map(|url| url.origin().ascii_serialization());
    if !everything && origin.is_none() {
        return Err("invalid");
    }
    with_view(&app, &tab, SLOW, move |view, tell| {
        os::forget(
            view,
            origin.as_deref().filter(|_| !everything),
            Box::new(move |done| {
                if done.is_some() {
                    let _ = tell.send(());
                }
            }),
        );
    })
    .await
}

#[tauri::command]
pub(crate) fn desktop_browser_downloads(
    window: WebviewWindow,
    browser: State<'_, Browser>,
) -> Reply<Value> {
    allowed(&window)?;
    let list = browser.downloads.lock().map_err(|_| FAILED)?;
    Ok(json!(list.iter().rev().collect::<Vec<_>>()))
}

#[tauri::command]
pub(crate) async fn desktop_browser_folder(
    app: AppHandle,
    window: WebviewWindow,
    browser: State<'_, Browser>,
    file: Option<u64>,
) -> Reply<()> {
    allowed(&window)?;
    let folder = match file {
        Some(id) => {
            let list = browser.downloads.lock().map_err(|_| FAILED)?;
            let entry = list.iter().find(|entry| entry.id == id).ok_or(GONE)?;
            entry.path.parent().map(Path::to_path_buf).ok_or(GONE)?
        }
        None => download_folder(&app).ok_or(FAILED)?,
    };
    blocking(move || {
        if !folder.is_dir() {
            return Err(GONE);
        }
        crate::official_web::open_folder(&folder).map_err(|_| FAILED)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_typed_in_a_few_pieces() {
        assert_eq!(pieces("Привіт").concat(), "Привіт");
        assert!(pieces(&"a".repeat(160)).len() <= 24);
        assert_eq!(pieces(&"a".repeat(161)).len(), 1);
    }

    #[test]
    fn tab_names_and_areas_are_bounded() {
        assert!(named("browser:12") && named("browser:p3"));
        assert!(!named("") && !named("a/b") && !named(&"a".repeat(41)));
        assert!(FIRST.valid());
        assert!(
            !Area {
                width: f64::NAN,
                ..FIRST
            }
            .valid()
        );
        assert!(
            !Area {
                width: 0.0,
                ..FIRST
            }
            .valid()
        );
    }

    #[test]
    fn downloads_never_leave_the_folder() {
        let folder = std::env::temp_dir();
        for name in ["..\\..\\a.txt", "../a.txt", "", "...", "a:b.txt"] {
            let path = free_place(&folder, name).unwrap();
            assert_eq!(path.parent(), Some(folder.as_path()), "{name}");
        }
    }

    #[test]
    fn actions_are_a_closed_list() {
        for raw in [
            r#"{"tool":"open","url":"https://a.com"}"#,
            r#"{"tool":"click","item":3}"#,
            r#"{"tool":"type","item":3,"text":"a","submit":true}"#,
            r#"{"tool":"scroll","way":"down"}"#,
        ] {
            assert!(serde_json::from_str::<Act>(raw).is_ok(), "{raw}");
        }
        for raw in [
            r#"{"tool":"run","code":"alert(1)"}"#,
            r#"{"tool":"click","item":3,"script":"x"}"#,
        ] {
            assert!(serde_json::from_str::<Act>(raw).is_err(), "{raw}");
        }
    }
}
