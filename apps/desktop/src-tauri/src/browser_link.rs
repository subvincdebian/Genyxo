use crate::{
    browser_view::{self, Browser},
    code_workspace::blocking,
    desktop_prefs,
    native_account::Account,
    native_workspace::{self, Turns},
    os::link as os,
    packaged_workspace_window,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    sync::{mpsc, oneshot},
};

pub(crate) const HOST: &str = "com.genyxo.desktop";
const ORIGIN: &str = "chrome-extension://lapihogocdmboaimimfcimgihonhpaga/";
const FOLDER: &str = "browser-link";
const CARD: &str = "host.json";
const ASSETS: &str = "/extension/";
const BUILD: &str = "extension/build.txt";
const EVENT: &str = "desktop:browser";
const LINKED: &str = "desktop:browser-chrome";
const FAILED: &str = "failed";
const DENIED: &str = "denied";
const GONE: &str = "missing";
const AWAY: &str = "away";
const FROM_BROWSER: usize = 24 * 1024 * 1024;
const TO_BROWSER: usize = 1_000_000;
const PART: usize = 150_000;
const MAX_LINKS: usize = 6;
const MAX_TABS: usize = 60;
const GREETING: Duration = Duration::from_secs(10);
const AGAIN: Duration = Duration::from_millis(1_500);
const REPLY: Duration = Duration::from_secs(15);
const CARD_OPERATIONS: [&str; 8] = [
    "models-list",
    "keys-list",
    "conversations-list",
    "conversations-messages",
    "conversations-delete",
    "interactions-get",
    "voice-transcribe",
    "account-overview",
];
type Reply<T> = Result<T, &'static str>;

pub(crate) type Reader = Box<dyn AsyncRead + Send + Unpin>;
pub(crate) type Writer = Box<dyn AsyncWrite + Send + Unpin>;

async fn read_frame(input: &mut Reader, limit: usize) -> Option<Vec<u8>> {
    let size = usize::try_from(input.read_u32_le().await.ok()?).ok()?;
    if size == 0 || size > limit {
        return None;
    }
    let mut frame = vec![0; size];
    input.read_exact(&mut frame).await.ok()?;
    Some(frame)
}

async fn write_frame(output: &mut Writer, frame: &[u8]) -> Option<()> {
    output
        .write_u32_le(u32::try_from(frame.len()).ok()?)
        .await
        .ok()?;
    output.write_all(frame).await.ok()?;
    output.flush().await.ok()
}

fn frames(value: &Value, serial: u64) -> Vec<Vec<u8>> {
    let text = value.to_string();
    if text.len() <= PART {
        return vec![text.into_bytes()];
    }
    let mut parts = Vec::new();
    let mut rest = text.as_str();
    while !rest.is_empty() {
        let mut end = rest.len().min(PART);
        while !rest.is_char_boundary(end) {
            end -= 1;
        }
        let (part, next) = rest.split_at(end);
        rest = next;
        parts.push(
            json!({ "kind": "part", "id": serial, "last": rest.is_empty(), "text": part })
                .to_string()
                .into_bytes(),
        );
    }
    parts
}

pub(crate) fn host() -> bool {
    let Some(origin) = std::env::args().find(|word| word.starts_with("chrome-extension://")) else {
        return false;
    };
    if origin == ORIGIN
        && let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
    {
        runtime.block_on(relay());
        runtime.shutdown_background();
    }
    true
}

fn pump(mut input: Reader, limit: usize) -> mpsc::Receiver<Vec<u8>> {
    let (tell, told) = mpsc::channel(32);
    tokio::spawn(async move {
        while let Some(frame) = read_frame(&mut input, limit).await {
            if tell.send(frame).await.is_err() {
                return;
            }
        }
    });
    told
}

async fn relay() {
    let mut browser = pump(Box::new(tokio::io::stdin()), FROM_BROWSER);
    let mut output: Writer = Box::new(tokio::io::stdout());
    loop {
        let Some((input, mut desktop)) = os::reach().await else {
            if write_frame(&mut output, br#"{"kind":"away"}"#)
                .await
                .is_none()
            {
                return;
            }
            let rest = tokio::time::sleep(AGAIN);
            tokio::pin!(rest);
            loop {
                tokio::select! {
                    () = &mut rest => break,
                    frame = browser.recv() => match frame {
                        Some(frame) => if frame == br#"{"kind":"start"}"# { os::launch() },
                        None => return,
                    },
                }
            }
            continue;
        };
        let mut answers = pump(input, TO_BROWSER);
        if write_frame(&mut output, br#"{"kind":"here"}"#)
            .await
            .is_none()
        {
            return;
        }
        loop {
            tokio::select! {
                frame = browser.recv() => match frame {
                    Some(frame) => if write_frame(&mut desktop, &frame).await.is_none() { break },
                    None => return,
                },
                frame = answers.recv() => match frame {
                    Some(frame) => if write_frame(&mut output, &frame).await.is_none() { return },
                    None => break,
                },
            }
        }
    }
}

struct Link {
    id: String,
    name: String,
    out: mpsc::UnboundedSender<Value>,
    waits: Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>,
    serial: AtomicU64,
}

#[derive(Default)]
pub(crate) struct Links {
    list: Mutex<Vec<Arc<Link>>>,
    held: Mutex<HashMap<String, Vec<String>>>,
}

impl Links {
    fn find(&self, tab: &str) -> Option<(Arc<Link>, u64)> {
        let (link, number) = parts(tab)?;
        let list = self.list.lock().ok()?;
        let found = list.iter().find(|item| item.id == link)?;
        Some((found.clone(), number))
    }
    fn last(&self) -> Option<Arc<Link>> {
        self.list.lock().ok()?.last().cloned()
    }
    fn names(&self) -> Vec<String> {
        self.list
            .lock()
            .map(|list| list.iter().map(|link| link.name.clone()).collect())
            .unwrap_or_default()
    }
    pub(crate) fn holds(&self, tab: &str) -> bool {
        self.held
            .lock()
            .is_ok_and(|held| held.values().flatten().any(|item| item == tab))
    }
    fn keep(&self, owner: &str, tabs: Vec<String>) -> Reply<Vec<Arc<Link>>> {
        let mut held = self.held.lock().map_err(|_| FAILED)?;
        let before = if tabs.is_empty() {
            held.remove(owner)
        } else {
            held.insert(owner.to_owned(), tabs.clone())
        };
        drop(held);
        let touched: BTreeSet<String> = before
            .into_iter()
            .flatten()
            .chain(tabs)
            .filter_map(|tab| Some(parts(&tab)?.0.to_owned()))
            .collect();
        let list = self.list.lock().map_err(|_| FAILED)?;
        Ok(list
            .iter()
            .filter(|link| touched.contains(&link.id))
            .cloned()
            .collect())
    }
    fn numbers(&self, link: &str) -> BTreeSet<u64> {
        self.held
            .lock()
            .map(|held| {
                held.values()
                    .flatten()
                    .filter_map(|tab| parts(tab))
                    .filter(|(id, _)| *id == link)
                    .map(|(_, number)| number)
                    .collect()
            })
            .unwrap_or_default()
    }
}

fn link_id(id: &str) -> bool {
    id.len() == 8 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn parts(tab: &str) -> Option<(&str, u64)> {
    let (link, number) = tab.strip_prefix("chrome:")?.split_once('-')?;
    link_id(link).then_some((link, number.parse().ok()?))
}

pub(crate) fn outside(tab: &str) -> bool {
    tab.starts_with("chrome:")
}

async fn request(
    link: &Link,
    tab: Option<u64>,
    what: &str,
    input: &Value,
    limit: Duration,
) -> Reply<Value> {
    let id = link.serial.fetch_add(1, Ordering::Relaxed) + 1;
    let (tell, told) = oneshot::channel();
    link.waits.lock().map_err(|_| FAILED)?.insert(id, tell);
    let sent = link
        .out
        .send(json!({ "kind": "ask", "id": id, "do": what, "tab": tab, "input": input }));
    let answer = match sent {
        Ok(()) => tokio::time::timeout(limit, told).await.map_err(|_| "slow"),
        Err(_) => Err(GONE),
    };
    if let Ok(mut waits) = link.waits.lock() {
        waits.remove(&id);
    }
    match answer?.map_err(|_| GONE)? {
        Ok(value) => Ok(value),
        Err(why) => Err(match why.as_str() {
            "closed" => "closed",
            DENIED => DENIED,
            GONE => GONE,
            "slow" => "slow",
            _ => FAILED,
        }),
    }
}

pub(crate) async fn ask(
    app: &AppHandle,
    tab: &str,
    what: &str,
    input: Value,
    limit: Duration,
) -> Reply<Value> {
    let (link, number) = app.state::<Links>().find(tab).ok_or(GONE)?;
    request(&link, Some(number), what, &input, limit).await
}

async fn hold(app: &AppHandle, owner: &str, tabs: Vec<String>) -> Reply<()> {
    if tabs.len() > MAX_TABS || tabs.iter().any(|tab| parts(tab).is_none()) {
        return Err("invalid");
    }
    for link in app.state::<Links>().keep(owner, tabs)? {
        let tabs = app.state::<Links>().numbers(&link.id);
        request(&link, None, "hold", &json!({ "tabs": tabs }), REPLY).await?;
    }
    Ok(())
}

#[derive(Deserialize)]
struct Hello {
    browser: String,
    name: String,
}

pub(crate) fn attend(app: AppHandle, input: Reader, output: Writer) {
    tauri::async_runtime::spawn(async move {
        let _ = serve(&app, input, output).await;
    });
}

async fn serve(app: &AppHandle, mut input: Reader, mut output: Writer) -> Option<()> {
    let first = tokio::time::timeout(GREETING, read_frame(&mut input, PART))
        .await
        .ok()??;
    let hello: Hello = serde_json::from_slice(&first).ok()?;
    if !link_id(&hello.browser) {
        return None;
    }
    let (out, mut waiting) = mpsc::unbounded_channel::<Value>();
    let link = Arc::new(Link {
        id: hello.browser,
        name: hello
            .name
            .chars()
            .filter(|c| !c.is_control())
            .take(40)
            .collect(),
        out,
        waits: Mutex::default(),
        serial: AtomicU64::default(),
    });
    let links = app.state::<Links>();
    {
        let mut list = links.list.lock().ok()?;
        list.retain(|item| item.id != link.id);
        if list.len() >= MAX_LINKS {
            return None;
        }
        list.push(link.clone());
    }
    let _ = link.out.send(json!({
        "kind": "welcome",
        "build": build(app),
        "version": app.package_info().version.to_string(),
    }));
    tell(app);
    let writer = tauri::async_runtime::spawn(async move {
        let mut serial = 0;
        while let Some(value) = waiting.recv().await {
            serial += 1;
            for frame in frames(&value, serial) {
                if write_frame(&mut output, &frame).await.is_none() {
                    return;
                }
            }
        }
    });
    while let Some(frame) = read_frame(&mut input, FROM_BROWSER).await {
        let Ok(message) = serde_json::from_slice::<Message>(&frame) else {
            break;
        };
        take(app, &link, message);
    }
    writer.abort();
    if let Ok(mut list) = links.list.lock() {
        list.retain(|item| !Arc::ptr_eq(item, &link));
    }
    if let Ok(mut waits) = link.waits.lock() {
        waits.clear();
    }
    if let Ok(mut held) = links.held.lock() {
        let own = format!("{}/", link.id);
        held.retain(|owner, _| !owner.starts_with(&own));
    }
    tell(app);
    Some(())
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Message {
    Call {
        id: String,
        panel: String,
        name: String,
        input: Value,
    },
    Answer {
        id: u64,
        ok: bool,
        #[serde(default)]
        value: Value,
    },
    Event {
        event: Value,
    },
    Gone {
        panel: String,
    },
}

fn take(app: &AppHandle, link: &Arc<Link>, message: Message) {
    match message {
        Message::Answer { id, ok, value } => {
            let wait = link
                .waits
                .lock()
                .ok()
                .and_then(|mut waits| waits.remove(&id));
            if let Some(wait) = wait {
                let _ = wait.send(if ok {
                    Ok(value)
                } else {
                    Err(value.as_str().unwrap_or(FAILED).to_owned())
                });
            }
        }
        Message::Event { event } => {
            let own = |name: &str| {
                event[name]
                    .as_str()
                    .is_some_and(|tab| parts(tab).is_some_and(|(id, _)| id == link.id))
            };
            if own("tab") && (event["kind"] != "opened" || own("opened")) {
                let _ = app.emit_to("main", EVENT, event);
            }
        }
        Message::Gone { panel } => {
            let app = app.clone();
            let owner = format!("{}/{panel}", link.id);
            tauri::async_runtime::spawn(async move {
                let _ = hold(&app, &owner, Vec::new()).await;
            });
        }
        Message::Call {
            id,
            panel,
            name,
            input,
        } => {
            let (app, link) = (app.clone(), link.clone());
            tauri::async_runtime::spawn(async move {
                let result = answer(&app, &link, &panel, &name, input).await;
                let (ok, value) = match result {
                    Ok(value) => (true, value),
                    Err(value) => (false, value),
                };
                let _ = link
                    .out
                    .send(json!({ "kind": "reply", "id": id, "ok": ok, "value": value }));
            });
        }
    }
}

#[derive(Deserialize)]
struct Operation {
    operation: String,
    input: Value,
}
#[derive(Deserialize)]
struct Start {
    turn: native_workspace::Turn,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stop {
    client_request_id: String,
}
#[derive(Deserialize)]
struct Image {
    url: String,
}
#[derive(Deserialize)]
struct Place {
    busy: Vec<String>,
}
#[derive(Deserialize)]
struct Look {
    tab: String,
    from: u32,
}
#[derive(Deserialize)]
struct Do {
    tab: String,
    act: browser_view::Act,
    terms: browser_view::Terms,
}

fn read<T: DeserializeOwned>(input: Value) -> Result<T, Value> {
    serde_json::from_value(input).map_err(|_| json!("invalid"))
}
fn give<T: Serialize, E: Serialize>(result: Result<T, E>) -> Result<Value, Value> {
    match result {
        Ok(value) => serde_json::to_value(value).map_err(|_| json!(FAILED)),
        Err(error) => Err(serde_json::to_value(error).unwrap_or_else(|_| json!(FAILED))),
    }
}

async fn answer(
    app: &AppHandle,
    link: &Arc<Link>,
    panel: &str,
    name: &str,
    input: Value,
) -> Result<Value, Value> {
    let account = app.state::<Account>();
    let turns = app.state::<Turns>();
    let own = |tab: &str| {
        parts(tab)
            .is_some_and(|(id, _)| id == link.id)
            .then_some(())
            .ok_or_else(|| json!(DENIED))
    };
    match name {
        "desktop_account_status" => give(Ok::<_, Value>(account.status().await)),
        "desktop_workspace_call" => {
            let Operation { operation, input } = read(input)?;
            if !CARD_OPERATIONS.contains(&operation.as_str()) {
                return Err(json!({ "code": "forbidden" }));
            }
            give(native_workspace::call(&account, &operation, &input).await)
        }
        "desktop_workspace_stream" => {
            let Start { turn } = read(input)?;
            let (out, panel) = (link.out.clone(), panel.to_owned());
            give(native_workspace::stream(
                &account,
                &turns,
                turn,
                move |event| {
                    let _ = out.send(json!({
                        "kind": "event",
                        "to": panel,
                        "name": native_workspace::EVENT,
                        "payload": event,
                    }));
                },
            ))
        }
        "desktop_workspace_stop" => {
            let Stop { client_request_id } = read(input)?;
            give(native_workspace::stop(&account, &turns, client_request_id).await)
        }
        "desktop_workspace_image" => {
            let Image { url } = read(input)?;
            give(native_workspace::image(&account, &url).await)
        }
        "desktop_browser_place" => {
            let Place { busy } = read(input)?;
            for tab in &busy {
                own(tab)?;
            }
            give(hold(app, &format!("{}/{panel}", link.id), busy).await)
        }
        "desktop_browser_look" => {
            let Look { tab, from } = read(input)?;
            own(&tab)?;
            give(browser_view::look(app, &app.state::<Browser>(), &tab, from).await)
        }
        "desktop_browser_act" => {
            let Do { tab, act, terms } = read(input)?;
            own(&tab)?;
            give(browser_view::act_on(app, &app.state::<Browser>(), &tab, act, terms).await)
        }
        "desktop_show" => {
            let handle = app.clone();
            give(
                app.run_on_main_thread(move || desktop_prefs::show_main(&handle))
                    .map_err(|_| FAILED),
            )
        }
        _ => Err(json!(DENIED)),
    }
}

fn tell(app: &AppHandle) {
    let _ = app.emit_to("main", LINKED, app.state::<Links>().names());
}

pub(crate) fn rest(app: &AppHandle) {
    if let Ok(list) = app.state::<Links>().list.lock() {
        for link in list.iter() {
            let _ = link.out.send(json!({ "kind": "rest" }));
        }
    }
}

fn home(app: &AppHandle) -> Reply<PathBuf> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| FAILED)?
        .join(FOLDER))
}

fn asset(app: &AppHandle, name: &str) -> Option<Vec<u8>> {
    Some(
        app.asset_resolver()
            .get(name.trim_start_matches('/').to_owned())?
            .bytes()
            .to_vec(),
    )
}

fn build(app: &AppHandle) -> String {
    asset(app, BUILD)
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .unwrap_or_default()
        .trim()
        .to_owned()
}

fn plain(name: &str) -> bool {
    !name.is_empty()
        && name.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        })
}

fn unpack(app: &AppHandle, home: &Path) -> Reply<()> {
    let folder = home.join("extension");
    let fresh = build(app);
    if fresh.is_empty() {
        return Err(FAILED);
    }
    if fs::read_to_string(folder.join("build.txt")).is_ok_and(|now| now.trim() == fresh) {
        return Ok(());
    }
    let names: Vec<String> = app
        .asset_resolver()
        .iter()
        .filter_map(|(name, _)| Some(name.strip_prefix(ASSETS)?.to_owned()))
        .filter(|name| plain(name))
        .collect();
    let old = folder.join("assets");
    if old.is_dir() {
        fs::remove_dir_all(old).map_err(|_| FAILED)?;
    }
    let mut last = Vec::new();
    for name in names {
        let bytes = asset(app, &format!("{ASSETS}{name}")).ok_or(FAILED)?;
        let path = folder.join(&name);
        if name == "build.txt" {
            last = bytes;
            continue;
        }
        fs::create_dir_all(path.parent().ok_or(FAILED)?).map_err(|_| FAILED)?;
        fs::write(path, bytes).map_err(|_| FAILED)?;
    }
    fs::write(folder.join("build.txt"), last).map_err(|_| FAILED)
}

fn join(app: &AppHandle) -> Reply<()> {
    let home = home(app)?;
    unpack(app, &home)?;
    let card = home.join(CARD);
    let program = std::env::current_exe().map_err(|_| FAILED)?;
    let text = json!({
        "name": HOST,
        "description": "Genyxo",
        "path": program,
        "type": "stdio",
        "allowed_origins": [ORIGIN],
    });
    fs::write(&card, text.to_string()).map_err(|_| FAILED)?;
    os::register(&card).map_err(|_| FAILED)
}

pub(crate) fn begin(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(os::listen(app.clone()));
    tauri::async_runtime::spawn_blocking(move || {
        if home(&handle).is_ok_and(|home| home.join(CARD).is_file()) {
            let _ = join(&handle);
        }
    });
}

fn allowed(window: &WebviewWindow) -> Reply<()> {
    (window.label() == "main" && packaged_workspace_window(window))
        .then_some(())
        .ok_or(DENIED)
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Step {
    State,
    On,
    Off,
    Folder,
}

#[tauri::command]
pub(crate) async fn desktop_browser_chrome(
    app: AppHandle,
    window: WebviewWindow,
    links: State<'_, Links>,
    step: Step,
) -> Reply<Value> {
    allowed(&window)?;
    let home = home(&app)?;
    let handle = app.clone();
    let place = home.clone();
    let on = blocking(move || {
        match step {
            Step::State => {}
            Step::On => join(&handle)?,
            Step::Off => {
                os::unregister();
                rest(&handle);
                let card = place.join(CARD);
                if card.is_file() {
                    fs::remove_file(card).map_err(|_| FAILED)?;
                }
            }
            Step::Folder => {
                crate::official_web::open_folder(&place.join("extension")).map_err(|_| FAILED)?;
            }
        }
        Ok(place.join(CARD).is_file())
    })
    .await?;
    Ok(json!({
        "on": on,
        "browsers": links.names(),
        "folder": home.join("extension"),
    }))
}

#[tauri::command]
pub(crate) async fn desktop_browser_reach(
    window: WebviewWindow,
    links: State<'_, Links>,
) -> Reply<String> {
    allowed(&window)?;
    let link = links.last().ok_or(AWAY)?;
    let tab = request(&link, None, "open", &Value::Null, REPLY).await?;
    let number = tab.as_u64().ok_or(FAILED)?;
    Ok(format!("chrome:{}-{number}", link.id))
}

#[tauri::command]
pub(crate) async fn desktop_browser_hold(
    app: AppHandle,
    window: WebviewWindow,
    tabs: Vec<String>,
) -> Reply<()> {
    allowed(&window)?;
    hold(&app, "main", tabs).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_messages_are_cut_below_the_browser_limit() {
        let value = json!({ "text": "Привіт \"світ\"\u{1}".repeat(40_000) });
        let list = frames(&value, 7);
        assert!(list.len() > 1 && list.iter().all(|frame| frame.len() < TO_BROWSER));
        let whole: String = list
            .iter()
            .map(|frame| {
                let part: Value = serde_json::from_slice(frame).unwrap();
                assert_eq!(part["id"], 7);
                part["text"].as_str().unwrap().to_owned()
            })
            .collect();
        assert_eq!(serde_json::from_str::<Value>(&whole).unwrap(), value);
        assert_eq!(frames(&json!({}), 1), vec![b"{}".to_vec()]);
    }

    #[test]
    fn tab_names_belong_to_one_browser() {
        assert_eq!(parts("chrome:0a1b2c3d-55"), Some(("0a1b2c3d", 55)));
        for bad in ["browser:5", "chrome:5", "chrome:zz-5", "chrome:0a1b2c3d-x"] {
            assert_eq!(parts(bad), None);
        }
        assert!(outside("chrome:0a1b2c3d-55") && !outside("browser:1"));
    }

    #[test]
    fn extension_files_never_leave_their_folder() {
        assert!(plain("assets/panel-Ab_1.js") && plain("manifest.json"));
        for bad in ["", "../x", "a//b", "/a", "a\\b", ".env", "a/.."] {
            assert!(!plain(bad));
        }
    }

    #[test]
    fn held_tabs_are_counted_across_owners() {
        let links = Links::default();
        links
            .keep("main", vec!["chrome:0a1b2c3d-1".into()])
            .unwrap();
        links
            .keep(
                "0a1b2c3d/p",
                vec!["chrome:0a1b2c3d-2".into(), "chrome:0a1b2c3d-1".into()],
            )
            .unwrap();
        assert_eq!(links.numbers("0a1b2c3d"), BTreeSet::from([1, 2]));
        links.keep("0a1b2c3d/p", Vec::new()).unwrap();
        assert!(links.holds("chrome:0a1b2c3d-1") && !links.holds("chrome:0a1b2c3d-2"));
    }
}
