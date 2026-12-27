use crate::{
    code_workspace::blocking,
    native_workspace::external_link,
    official_web::open_system_browser,
    os::{
        dialogs::consent,
        hands::{self, Place},
    },
    packaged_workspace_window,
    pet_window::{PET, Pet, companion_window, pet_page},
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow, ipc::Response};

pub(crate) const REFUSED: &str = "hands-unavailable";
const STOPPED: &str = "stopped";
const FILE: &str = "pet-hands.on";
const TAKEN: &str = "desktop:hands-taken";
const STEPS: u32 = 30;
const PICTURE: i32 = 1_600;
const MAX_TEXT: usize = 4_000;
const GRACE: u64 = 900;
const NUDGE: u64 = 60;
pub(crate) type Reply<T> = Result<T, &'static str>;

static RUNNING: AtomicBool = AtomicBool::new(false);
static HELD: AtomicBool = AtomicBool::new(false);
static QUIET_UNTIL: AtomicU64 = AtomicU64::new(0);
static TRAVEL: AtomicU64 = AtomicU64::new(0);
static LEFT: AtomicU32 = AtomicU32::new(0);
static FRAME: Mutex<Option<Frame>> = Mutex::new(None);
static APP: OnceLock<AppHandle> = OnceLock::new();

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Frame {
    pub(crate) screen: usize,
    pub(crate) left: f64,
    pub(crate) top: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
    pub(crate) scale: f64,
}
impl Frame {
    fn whole(&self, x: f64, y: f64) -> Option<(f64, f64)> {
        (x.is_finite()
            && y.is_finite()
            && x >= 0.0
            && y >= 0.0
            && x < self.width
            && y < self.height)
            .then_some((self.left + x * self.scale, self.top + y * self.scale))
    }
}

#[derive(Clone, Serialize)]
pub(crate) struct Item {
    pub(crate) kind: &'static str,
    pub(crate) name: String,
    pub(crate) value: String,
    pub(crate) area: [f64; 4],
}

#[derive(Serialize)]
pub(crate) struct Seen {
    app: String,
    title: String,
    width: f64,
    height: f64,
    offset: (f64, f64),
    items: Vec<Item>,
    windows: Vec<String>,
    left: u32,
}

pub(crate) struct View {
    pub(crate) frame: Frame,
    pub(crate) place: Place,
    pub(crate) items: Vec<Item>,
    pub(crate) windows: Vec<String>,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Button {
    #[default]
    Left,
    Right,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "tool",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum Action {
    Click {
        x: f64,
        y: f64,
        #[serde(default)]
        button: Button,
        #[serde(default)]
        double: bool,
        #[serde(default)]
        name: String,
    },
    Drag {
        x: f64,
        y: f64,
        to_x: f64,
        to_y: f64,
    },
    Scroll {
        x: f64,
        y: f64,
        lines: i32,
    },
    Type {
        text: String,
    },
    Press {
        keys: String,
    },
    Open {
        name: String,
    },
    Site {
        url: String,
    },
    Window {
        title: String,
    },
}

#[derive(Debug, PartialEq, Serialize)]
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

fn now() -> u64 {
    static START: OnceLock<Instant> = OnceLock::new();
    u64::try_from(START.get_or_init(Instant::now).elapsed().as_millis()).unwrap_or(u64::MAX)
}

fn rest() {
    TRAVEL.store(0, Ordering::Release);
    QUIET_UNTIL.store(now() + GRACE, Ordering::Release);
}

pub(crate) fn alive() -> bool {
    RUNNING.load(Ordering::Acquire) && !HELD.load(Ordering::Acquire)
}

pub(crate) fn person_moved(distance: u64) {
    if now() < QUIET_UNTIL.load(Ordering::Acquire) {
        TRAVEL.store(0, Ordering::Release);
    } else if TRAVEL.fetch_add(distance, Ordering::AcqRel) + distance > NUDGE {
        person_took_over();
    }
}

pub(crate) fn person_pressed(escape: bool) {
    if escape || now() >= QUIET_UNTIL.load(Ordering::Acquire) {
        person_took_over();
    }
}

fn person_took_over() {
    if !alive() || !RUNNING.swap(false, Ordering::AcqRel) {
        return;
    }
    std::thread::spawn(|| {
        hands::unwatch();
        if let Some(app) = APP.get() {
            let _ = app.emit_to(PET, TAKEN, ());
        }
    });
}

fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_owned)
        .collect()
}

const WEIGHTY: [&str; 78] = [
    "send",
    "submit",
    "post",
    "publish",
    "buy",
    "purchase",
    "pay",
    "checkout",
    "order",
    "book",
    "subscribe",
    "donate",
    "transfer",
    "delete",
    "remove",
    "erase",
    "empty",
    "discard",
    "format",
    "uninstall",
    "install",
    "reset",
    "confirm",
    "accept",
    "agree",
    "authorize",
    "allow",
    "approve",
    "sign",
    "share",
    "reply",
    "tweet",
    "call",
    "отправить",
    "отправка",
    "опубликовать",
    "купить",
    "оплатить",
    "заказать",
    "оформить",
    "удалить",
    "очистить",
    "стереть",
    "установить",
    "подтвердить",
    "принять",
    "разрешить",
    "согласен",
    "подписаться",
    "поделиться",
    "ответить",
    "позвонить",
    "надіслати",
    "відправити",
    "опублікувати",
    "купити",
    "сплатити",
    "замовити",
    "видалити",
    "встановити",
    "підтвердити",
    "прийняти",
    "дозволити",
    "senden",
    "kaufen",
    "bezahlen",
    "bestellen",
    "löschen",
    "installieren",
    "zulassen",
    "enviar",
    "comprar",
    "pagar",
    "eliminar",
    "envoyer",
    "acheter",
    "payer",
    "supprimer",
];
fn weighty(name: &str) -> bool {
    words(name)
        .iter()
        .any(|word| WEIGHTY.contains(&word.as_str()))
}

fn private(name: &str) -> bool {
    let low = name.to_lowercase();
    [
        "password",
        "passcode",
        "passphrase",
        "парол",
        "kennwort",
        "passwort",
        "contraseña",
        "mot de passe",
        "card number",
        "номер карт",
        "номер картк",
        "kartennummer",
        "número de tarjeta",
        "numéro de carte",
        "security code",
        "one-time",
        "одноразов",
        "verification code",
        "код подтверж",
        "код підтверд",
        "recovery phrase",
        "seed phrase",
        "private key",
        "secret key",
        "api key",
    ]
    .iter()
    .any(|part| low.contains(part))
        || words(name).iter().any(|word| {
            ["cvv", "cvc", "cvv2", "pin", "otp", "iban", "ssn"].contains(&word.as_str())
        })
}

fn card_like(text: &str) -> bool {
    let mut run: Vec<u32> = Vec::new();
    let mut found = false;
    let mut check = |run: &mut Vec<u32>| {
        if (13..=19).contains(&run.len()) {
            let sum: u32 = run
                .iter()
                .rev()
                .enumerate()
                .map(|(index, digit)| match (index % 2, digit * 2) {
                    (0, _) => *digit,
                    (_, twice) if twice > 9 => twice - 9,
                    (_, twice) => twice,
                })
                .sum();
            found |= sum.is_multiple_of(10);
        }
        run.clear();
    };
    for symbol in text.chars() {
        match symbol.to_digit(10) {
            Some(digit) => run.push(digit),
            None if matches!(symbol, ' ' | '-') && !run.is_empty() => {}
            None => check(&mut run),
        }
    }
    check(&mut run);
    found
}

pub(crate) fn closed_app(program: &str) -> bool {
    let low = program.to_lowercase();
    let low = low.strip_suffix(".exe").unwrap_or(&low);
    [
        "1password",
        "bitwarden",
        "keepass",
        "lastpass",
        "dashlane",
        "enpass",
        "nordpass",
        "roboform",
        "protonpass",
        "proton pass",
        "keychain",
        "passwords",
        "authenticator",
        "powershell",
        "windowsterminal",
        "terminal",
        "iterm",
        "ghostty",
        "alacritty",
        "wezterm",
        "kitty",
        "script editor",
        "automator",
        "regedit",
        "credentialuibroker",
        "consent",
    ]
    .iter()
    .any(|part| low.contains(part))
        || [
            "cmd",
            "wt",
            "pwsh",
            "conhost",
            "openconsole",
            "bash",
            "wsl",
            "mmc",
            "mintty",
            "warp",
            "hyper",
            "mshta",
            "wscript",
            "cscript",
            "lockapp",
            "logonui",
            "taskmgr",
        ]
        .contains(&low)
}

fn command_like(text: &str) -> bool {
    words(text).iter().any(|word| {
        [
            "cmd",
            "powershell",
            "pwsh",
            "wt",
            "wsl",
            "bash",
            "regedit",
            "mshta",
            "wscript",
            "cscript",
            "rundll32",
            "regsvr32",
            "certutil",
            "bitsadmin",
            "msiexec",
            "terminal",
            "терминал",
            "термінал",
        ]
        .contains(&word.as_str())
    }) || text.to_lowercase().contains("командная строка")
}

fn editor(program: &str) -> bool {
    let low = program.to_lowercase();
    [
        "notepad",
        "winword",
        "wordpad",
        "excel",
        "powerpnt",
        "onenote",
        "soffice",
        "obsidian",
        "textedit",
        "microsoft word",
        "pages",
        "numbers",
        "keynote",
        "notes",
    ]
    .iter()
    .any(|part| low.starts_with(part))
}

fn seeker(name: &str) -> bool {
    let low = name.to_lowercase();
    [
        "search",
        "поиск",
        "найти",
        "пошук",
        "знайти",
        "suche",
        "suchen",
        "buscar",
        "rechercher",
        "address",
        "адрес",
        "адреса",
        "url",
        "file name",
        "имя файла",
        "ім'я файлу",
        "find",
    ]
    .iter()
    .any(|part| low.contains(part))
}

pub(crate) fn closest<'a>(wanted: &str, names: &'a [String]) -> Option<&'a String> {
    let low = wanted.trim().to_lowercase();
    if low.is_empty() {
        return None;
    }
    let by = |fits: &dyn Fn(&str) -> bool| {
        names
            .iter()
            .filter(|name| fits(&name.to_lowercase()))
            .min_by_key(|name| name.chars().count())
    };
    by(&|name| name == low)
        .or_else(|| by(&|name| name.starts_with(&low)))
        .or_else(|| by(&|name| name.contains(&low)))
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Combo {
    pub(crate) main: bool,
    pub(crate) control: bool,
    pub(crate) alt: bool,
    pub(crate) shift: bool,
    pub(crate) system: bool,
    pub(crate) key: String,
}
pub(crate) const NAMED: [&str; 27] = [
    "enter",
    "escape",
    "tab",
    "space",
    "backspace",
    "delete",
    "up",
    "down",
    "left",
    "right",
    "home",
    "end",
    "pageup",
    "pagedown",
    "f1",
    "f2",
    "f3",
    "f4",
    "f5",
    "f6",
    "f7",
    "f8",
    "f9",
    "f10",
    "f11",
    "f12",
    "win",
];
fn combo(text: &str) -> Option<Combo> {
    let low = text.trim().to_lowercase();
    let mut found = Combo::default();
    let parts: Vec<&str> = low.split('+').map(str::trim).collect();
    let (last, held) = parts.split_last()?;
    for part in held {
        let slot = match *part {
            "ctrl" | "cmd" | "command" | "meta" => &mut found.main,
            "control" => &mut found.control,
            "alt" | "option" => &mut found.alt,
            "shift" => &mut found.shift,
            "win" | "super" => &mut found.system,
            _ => return None,
        };
        if std::mem::replace(slot, true) {
            return None;
        }
    }
    let key = match *last {
        "return" => "enter",
        "esc" => "escape",
        "del" => "delete",
        "arrowup" => "up",
        "arrowdown" => "down",
        "arrowleft" => "left",
        "arrowright" => "right",
        other => other,
    };
    let single = key.len() == 1 && key.bytes().all(|b| b.is_ascii_alphanumeric());
    if !single && !NAMED.contains(&key) {
        return None;
    }
    let locked = found.system && !["d", "e", "up", "down", "left", "right"].contains(&key)
        || found.alt && (found.main || found.control) && key == "delete"
        || cfg!(target_os = "macos") && found.main && ["q", "space"].contains(&key);
    found.key = key.to_owned();
    (!locked).then_some(found)
}

struct Around<'a> {
    program: &'a str,
    focus: &'a hands::Focus,
}

fn typing(text: &str, around: &Around<'_>) -> Option<Done> {
    if text.is_empty() || text.len() > MAX_TEXT {
        return Some(done("refused", "the text is empty or too long"));
    }
    if around.focus.secret || private(&around.focus.name) || card_like(text) {
        return Some(done("refused", "private"));
    }
    if hands::shell_program(around.program) && command_like(text) {
        return Some(done("refused", "commands"));
    }
    (text.contains(['\n', '\r', '\t']) && !editor(around.program)).then(|| done("ask", text))
}

fn pressing(keys: &Combo, around: &Around<'_>) -> Option<Done> {
    let Around { program, focus } = around;
    match keys.key.as_str() {
        "enter" if editor(program) && !keys.main => None,
        "enter" | "space" if !focus.editable => {
            weighty(&focus.name).then(|| done("ask", focus.name.clone()))
        }
        "enter" if !keys.main && !keys.control && seeker(&focus.name) => None,
        "enter" => Some(done("ask", "Enter")),
        "delete" | "backspace" if !focus.editable && !editor(program) => {
            Some(done("ask", keys.key.clone()))
        }
        _ => None,
    }
}

fn place_allowed(place: &Place) -> Result<(), Done> {
    if place.own || place.elevated || closed_app(&place.program) {
        return Err(done("refused", format!("closed: {}", place.program)));
    }
    Ok(())
}

fn act(action: &Action, approved: bool) -> Reply<Done> {
    let frame = FRAME.lock().map_err(|_| REFUSED)?.ok_or(REFUSED)?;
    let point = |x: f64, y: f64| frame.whole(x, y).ok_or("outside");
    let held =
        |verdict: Option<Done>| verdict.filter(|verdict| !approved || verdict.state != "ask");
    let open_at = |at: (f64, f64)| place_allowed(&hands::place_at(at));
    match action {
        Action::Click {
            x,
            y,
            button,
            double,
            name,
        } => {
            let at = point(*x, *y)?;
            if let Err(no) = open_at(at) {
                return Ok(no);
            }
            let names = hands::names_at(at);
            if !name.is_empty() && !names.is_empty() && !names.contains(name) {
                return Ok(done("changed", names.first().cloned().unwrap_or_default()));
            }
            let heavy = names
                .iter()
                .take(2)
                .chain([name])
                .find(|name| weighty(name));
            if let Some(verdict) = held(heavy.map(|name| done("ask", name.clone()))) {
                return Ok(verdict);
            }
            hands::click(at, *button, if *double { 2 } else { 1 })?;
        }
        Action::Drag { x, y, to_x, to_y } => {
            let (from, to) = (point(*x, *y)?, point(*to_x, *to_y)?);
            for at in [from, to] {
                if let Err(no) = open_at(at) {
                    return Ok(no);
                }
            }
            hands::drag(from, to)?;
        }
        Action::Scroll { x, y, lines } => {
            let at = point(*x, *y)?;
            if let Err(no) = open_at(at) {
                return Ok(no);
            }
            hands::scroll(at, (*lines).clamp(-40, 40))?;
        }
        Action::Type { .. } | Action::Press { .. } => {
            let front = hands::front_place();
            if let Err(no) = place_allowed(&front) {
                return Ok(no);
            }
            let focus = hands::focus();
            let around = Around {
                program: &front.program,
                focus: &focus,
            };
            match action {
                Action::Type { text } => {
                    if let Some(verdict) = held(typing(text, &around)) {
                        return Ok(verdict);
                    }
                    hands::write(text)?;
                }
                Action::Press { keys } => {
                    let Some(keys) = combo(keys) else {
                        return Ok(done("refused", "these keys are not allowed"));
                    };
                    if let Some(verdict) = held(pressing(&keys, &around)) {
                        return Ok(verdict);
                    }
                    hands::press(&keys)?;
                }
                _ => return Err(REFUSED),
            }
        }
        Action::Open { name } => {
            if closed_app(name) || command_like(name) {
                return Ok(done("refused", format!("closed: {name}")));
            }
            return match hands::open_app(name)? {
                Ok(name) => Ok(done("done", name)),
                Err(near) => Ok(done("missing", near.join(", "))),
            };
        }
        Action::Site { url } => {
            let Some(url) = external_link(url) else {
                return Ok(done("refused", "only https addresses"));
            };
            open_system_browser(url.as_str())?;
        }
        Action::Window { title } => {
            return match hands::switch_to(title)? {
                Ok(place) => Ok(match place_allowed(&place) {
                    Ok(()) => done("done", place.title),
                    Err(no) => no,
                }),
                Err(near) => Ok(done("missing", near.join(", "))),
            };
        }
    }
    Ok(done("done", ""))
}

fn mark(app: &AppHandle) -> Reply<PathBuf> {
    app.path()
        .app_local_data_dir()
        .map(|folder| folder.join(FILE))
        .map_err(|_| REFUSED)
}

fn allowed(app: &AppHandle) -> bool {
    mark(app).is_ok_and(|file| file.is_file())
}

fn finish() {
    if RUNNING.swap(false, Ordering::AcqRel) {
        hands::unwatch();
    }
    HELD.store(false, Ordering::Release);
}

fn task_window(window: &WebviewWindow) -> Reply<()> {
    if !pet_page(window) {
        return Err(REFUSED);
    }
    if !alive() {
        return Err(STOPPED);
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn desktop_hands_allowed(app: AppHandle, window: WebviewWindow) -> Reply<bool> {
    if !companion_window(&window) {
        return Err(REFUSED);
    }
    Ok(allowed(&app))
}

#[tauri::command]
pub(crate) async fn desktop_hands_allow(
    app: AppHandle,
    window: WebviewWindow,
    on: bool,
    russian: bool,
) -> Reply<bool> {
    if !packaged_workspace_window(&window) {
        return Err(REFUSED);
    }
    let file = mark(&app)?;
    if !on {
        finish();
        if file.exists() {
            fs::remove_file(file).map_err(|_| REFUSED)?;
        }
        return Ok(false);
    }
    let text = if russian {
        "Разрешить питомцу управлять компьютером?\n\nПосле вашей просьбы он будет сам нажимать, печатать и открывать программы и сайты. Для этого снимки экрана и названия окон и кнопок уходят модели и остаются в этом разговоре.\n\nПеред отправкой, покупкой, удалением и установкой он спрашивает. Пароли и данные карт не вводит. Он может ошибаться, поэтому следите за работой.\n\nОстановить можно в любой момент: Esc или движение мышью."
    } else {
        "Let the pet control the computer?\n\nWhen you ask, it will click, type and open programs and sites by itself. For that, screen pictures and the names of windows and buttons go to the model and stay in this conversation.\n\nIt asks before sending, buying, deleting or installing. It never enters passwords or card details. It can make mistakes, so keep an eye on it.\n\nStop it at any moment: press Esc or move the mouse."
    };
    if !consent(&window, text, true).await? {
        return Ok(false);
    }
    if !hands::ready(true) {
        return Err("access");
    }
    fs::write(file, b"").map_err(|_| REFUSED)?;
    Ok(true)
}

#[tauri::command]
pub(crate) async fn desktop_hands_begin(app: AppHandle, window: WebviewWindow) -> Reply<()> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    if !allowed(&app) {
        return Err("off");
    }
    if !hands::ready(true) {
        return Err("access");
    }
    let _ = APP.set(app);
    finish();
    rest();
    LEFT.store(STEPS, Ordering::Release);
    RUNNING.store(true, Ordering::Release);
    blocking(|| {
        hands::watch().inspect_err(|_| RUNNING.store(false, Ordering::Release))?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub(crate) fn desktop_hands_hold(window: WebviewWindow, on: bool) -> Reply<()> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    if !RUNNING.load(Ordering::Acquire) {
        return Err(STOPPED);
    }
    rest();
    HELD.store(on, Ordering::Release);
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_hands_end(window: WebviewWindow) -> Reply<()> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    blocking(|| {
        finish();
        Ok(())
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_hands_look(window: WebviewWindow) -> Reply<Seen> {
    task_window(&window)?;
    let left = LEFT
        .try_update(Ordering::AcqRel, Ordering::Acquire, |left| {
            left.checked_sub(1)
        })
        .map_err(|_| "limit")?
        - 1;
    blocking(move || {
        let view = hands::look(&window)?;
        if place_allowed(&view.place).is_err() {
            return Err("closed");
        }
        let scale = window.scale_factor().map_err(|_| REFUSED)?;
        let corner = window.outer_position().map_err(|_| REFUSED)?;
        let unit = if cfg!(target_os = "macos") {
            scale
        } else {
            1.0
        };
        let Frame {
            left: x,
            top: y,
            width,
            height,
            scale: size,
            ..
        } = view.frame;
        *FRAME.lock().map_err(|_| REFUSED)? = Some(view.frame);
        Ok(Seen {
            app: view.place.program,
            title: view.place.title,
            width,
            height,
            offset: (
                (f64::from(corner.x) / unit - x) / size,
                (f64::from(corner.y) / unit - y) / size,
            ),
            items: view.items,
            windows: view.windows,
            left,
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_hands_picture(
    app: AppHandle,
    window: WebviewWindow,
) -> Reply<Response> {
    task_window(&window)?;
    blocking(move || {
        if hands::secrets_shown() {
            return Err("closed");
        }
        let screen = FRAME.lock().map_err(|_| REFUSED)?.ok_or(REFUSED)?.screen;
        crate::os::screen::take(&app, &format!("screen:{screen}"), PICTURE)
            .map(Response::new)
            .ok_or("access")
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_hands_act(
    window: WebviewWindow,
    pet: State<'_, Pet>,
    action: Action,
    approved: bool,
) -> Reply<Done> {
    task_window(&window)?;
    let pet = pet.inner().clone();
    blocking(move || {
        let _through = pet.see_through(&window);
        std::thread::sleep(Duration::from_millis(30));
        let result = act(&action, approved);
        if !alive() {
            return Err(STOPPED);
        }
        match result {
            Err(reason) if reason != REFUSED => Ok(done("failed", reason)),
            result => result,
        }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weighty_buttons_are_recognised_by_whole_words() {
        for name in [
            "Send",
            "Buy now",
            "Удалить файл",
            "Надіслати",
            "Install update",
            "Löschen",
        ] {
            assert!(weighty(name), "{name}");
        }
        for name in [
            "Resend later list",
            "Notebook",
            "Search",
            "Открыть",
            "Sender",
        ] {
            assert!(!weighty(name), "{name}");
        }
    }

    #[test]
    fn private_fields_and_card_numbers_are_never_typed() {
        for name in [
            "Password",
            "Введите пароль",
            "CVV",
            "Card number",
            "Код подтверждения",
        ] {
            assert!(private(name), "{name}");
        }
        assert!(!private("Shipping city"));
        assert!(card_like("pay 4242 4242 4242 4242 now"));
        assert!(card_like("4242424242424242"));
        assert!(!card_like("4242424242424241"));
        assert!(!card_like("+380 44 123 45 67"));
    }

    #[test]
    fn terminals_and_password_managers_stay_closed() {
        for name in [
            "WindowsTerminal.exe",
            "cmd.exe",
            "powershell.exe",
            "KeePassXC.exe",
            "1Password",
            "Terminal",
            "regedit.exe",
        ] {
            assert!(closed_app(name), "{name}");
        }
        for name in ["chrome.exe", "notepad.exe", "EXCEL.EXE", "Safari"] {
            assert!(!closed_app(name), "{name}");
        }
        assert!(command_like("cmd /c del"));
        assert!(!command_like("weekly report"));
    }

    #[test]
    fn keys_are_a_short_known_list() {
        let found = combo("Ctrl+Shift+T").unwrap();
        assert!(found.main && found.shift && found.key == "t");
        assert_eq!(combo("esc").unwrap().key, "escape");
        for bad in [
            "win+r",
            "win+x",
            "ctrl+alt+del",
            "ctrl+",
            "ctrl+ctrl+a",
            "play",
            "",
        ] {
            assert!(combo(bad).is_none(), "{bad}");
        }
    }

    fn around<'a>(program: &'a str, focus: &'a hands::Focus) -> Around<'a> {
        Around { program, focus }
    }

    #[test]
    fn enter_asks_unless_it_searches_or_edits_a_document() {
        let field = |name: &str| hands::Focus {
            name: name.into(),
            editable: true,
            secret: false,
        };
        let enter = combo("enter").unwrap();
        let chat = field("Message");
        assert_eq!(
            pressing(&enter, &around("slack.exe", &chat)).unwrap().state,
            "ask"
        );
        assert!(pressing(&enter, &around("notepad.exe", &chat)).is_none());
        let search = field("Address and search bar");
        assert!(pressing(&enter, &around("chrome.exe", &search)).is_none());
        let send = hands::Focus {
            name: "Send".into(),
            editable: false,
            secret: false,
        };
        assert!(pressing(&combo("space").unwrap(), &around("chrome.exe", &send)).is_some());
    }

    #[test]
    fn typed_text_respects_the_field_and_the_program() {
        let plain = hands::Focus::default();
        let secret = hands::Focus {
            secret: true,
            ..Default::default()
        };
        assert_eq!(
            typing("hello", &around("chrome.exe", &secret))
                .unwrap()
                .state,
            "refused"
        );
        assert!(typing("hello", &around("chrome.exe", &plain)).is_none());
        assert_eq!(
            typing("hi\n", &around("chrome.exe", &plain)).unwrap().state,
            "ask"
        );
        assert!(typing("a\nb", &around("notepad.exe", &plain)).is_none());
    }

    #[test]
    fn a_program_is_found_by_the_closest_name() {
        let names: Vec<String> = ["Google Chrome", "Chrome Remote Desktop", "Notepad"]
            .map(str::to_owned)
            .to_vec();
        assert_eq!(closest("chrome", &names).unwrap(), "Chrome Remote Desktop");
        assert_eq!(closest("google chrome", &names).unwrap(), "Google Chrome");
        assert!(closest("photoshop", &names).is_none());
    }

    #[test]
    fn points_outside_the_screen_are_refused() {
        let frame = Frame {
            screen: 0,
            left: -100.0,
            top: 0.0,
            width: 200.0,
            height: 100.0,
            scale: 2.0,
        };
        assert_eq!(frame.whole(10.0, 5.0), Some((-80.0, 10.0)));
        assert!(frame.whole(200.0, 5.0).is_none());
        assert!(frame.whole(f64::NAN, 5.0).is_none());
    }

    #[test]
    #[ignore = "moves the real mouse in tests/hands-page.html opened in Edge or Safari"]
    fn a_real_window_is_used_and_given_back() {
        assert!(hands::ready(true), "access");
        RUNNING.store(true, Ordering::Release);
        rest();
        hands::watch().unwrap();
        let wanted = if cfg!(windows) {
            "Genyxo hands test"
        } else {
            "Safari"
        };
        let place = hands::switch_to(wanted).unwrap().unwrap();
        assert!(place.title.contains("Genyxo hands test"), "{place:?}");
        let mut view = hands::seen_now().unwrap();
        for _ in 0..20 {
            if view.1.iter().any(|item| item.name == "City") {
                break;
            }
            std::thread::sleep(Duration::from_millis(300));
            view = hands::seen_now().unwrap();
        }
        let (frame, list) = view;
        *FRAME.lock().unwrap() = Some(frame);
        let names: Vec<_> = list.iter().map(|item| (item.kind, &item.name)).collect();
        assert!(
            names.iter().any(|(_, name)| *name == "City"),
            "{:?} {frame:?} {names:?}",
            hands::front_place()
        );
        let find = |name: &str| {
            let item = list.iter().find(|item| item.name == name).unwrap();
            let [x, y, w, h] = item.area;
            (item.kind, x + w / 2.0, y + h / 2.0)
        };
        let click = |name: &str, approved: bool| {
            let (_, x, y) = find(name);
            act(
                &Action::Click {
                    x,
                    y,
                    button: Button::Left,
                    double: false,
                    name: name.into(),
                },
                approved,
            )
            .unwrap()
        };
        let write = |text: &str| act(&Action::Type { text: text.into() }, false).unwrap();
        let said = |text: &str| {
            std::thread::sleep(Duration::from_millis(600));
            let list = hands::seen_now().unwrap().1;
            assert!(
                list.iter()
                    .any(|item| item.name == text || item.value == text),
                "{text}: {:?}",
                list.iter()
                    .map(|item| (&item.name, &item.value))
                    .collect::<Vec<_>>()
            );
        };
        assert_eq!(click("City", false), done("done", ""));
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(write("Львів 😀 test"), done("done", ""));
        said("Львів 😀 test");
        assert_eq!(click("Send", false).state, "ask");
        assert_eq!(click("Send", true).state, "done");
        said("sent 1");
        assert_eq!(find("Secret word").0, "password");
        assert_eq!(click("Secret word", false).state, "done");
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(write("hello"), done("refused", "private"));
        for name in ["Windows PowerShell", "Terminal"] {
            let closed = act(&Action::Open { name: name.into() }, true).unwrap();
            assert_eq!(closed.state, "refused");
        }
        std::thread::sleep(Duration::from_millis(GRACE + 100));
        let (_, x, y) = find("City");
        assert_eq!(
            act(&Action::Scroll { x, y, lines: 3 }, false)
                .unwrap()
                .state,
            "done"
        );
        assert!(alive(), "our own moves must not count as the person");
        std::thread::sleep(Duration::from_millis(200));
        hands::nudge();
        std::thread::sleep(Duration::from_millis(200));
        assert!(!RUNNING.load(Ordering::Acquire), "the person took over");
    }
}
