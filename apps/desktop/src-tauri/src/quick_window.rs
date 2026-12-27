//! One small helper window for the quick question and for dictation into another program.
//! Nothing is recorded or typed unless the person holds the key they chose.
use crate::{
    bundled_or_development_origin,
    desktop_prefs::{self, Prefs},
    os::keys::{self, down, front, give_back, modifiers_down, place, secret_field, type_text},
    packaged_origin, packaged_workspace_window,
    pet_window::PET,
};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicIsize, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, webview::NewWindowResponse,
};

pub(crate) const QUICK: &str = "quick";
const EVENT: &str = "desktop:quick";
const TALK: &str = "desktop:pet-talk";
pub(crate) const REFUSED: &str = "quick-unavailable";
pub(crate) const ALT: u32 = 1;
pub(crate) const CONTROL: u32 = 2;
pub(crate) const SHIFT: u32 = 4;
const LONGEST: Duration = Duration::from_secs(120);
const MAX_TEXT: usize = 12_000;
pub(crate) type Reply<T> = Result<T, &'static str>;

#[derive(Default)]
pub(crate) struct Quick {
    pub(crate) keys: keys::Keys,
    refused: Mutex<Vec<&'static str>>,
    target: AtomicIsize,
    before: AtomicIsize,
    open: AtomicBool,
    mode: Mutex<&'static str>,
    asked: Mutex<Option<String>>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Key {
    pub(crate) code: u16,
    pub(crate) held: u32,
}

pub(crate) fn key(text: &str) -> Option<Key> {
    let mut parts = text.split('+').collect::<Vec<_>>();
    let name = parts.pop()?;
    let mut held = 0;
    for part in parts {
        let flag = match part {
            "Ctrl" => CONTROL,
            "Alt" => ALT,
            "Shift" => SHIFT,
            _ => return None,
        };
        if held & flag != 0 {
            return None;
        }
        held |= flag;
    }
    let single = |prefix: &str| {
        name.strip_prefix(prefix)
            .filter(|rest| rest.len() == 1)
            .and_then(|rest| rest.bytes().next())
    };
    let function = name
        .strip_prefix('F')
        .and_then(|number| number.parse::<u16>().ok())
        .filter(|number| (1..=24).contains(number));
    let (code, alone) = if let Some(letter) = single("Key").filter(u8::is_ascii_uppercase) {
        (u16::from(letter), false)
    } else if let Some(digit) = single("Digit").filter(u8::is_ascii_digit) {
        (u16::from(digit), false)
    } else if let Some(number) = function {
        (0x6f + number, true)
    } else {
        match name {
            "Space" => (0x20, false),
            "Backquote" => (0xc0, false),
            "Pause" => (0x13, true),
            "Insert" => (0x2d, true),
            "ScrollLock" => (0x91, true),
            _ => return None,
        }
    };
    let enough = held & (CONTROL | ALT) != 0;
    (alone || enough).then_some(Key { code, held })
}

pub(crate) use crate::os::keys::stay_awake;

pub(crate) fn refused(app: &AppHandle) -> Vec<&'static str> {
    app.try_state::<Quick>()
        .and_then(|quick| quick.refused.lock().ok().map(|list| list.clone()))
        .unwrap_or_default()
}

pub(crate) fn apply(app: &AppHandle, prefs: &Prefs, awake: bool) -> Reply<()> {
    let wanted = |on: bool, text: &str| on.then(|| key(text)).flatten();
    let found = keys::listen(
        app,
        wanted(prefs.quick, &prefs.quick_key),
        wanted(prefs.dictate, &prefs.dictate_key),
        wanted(prefs.talk, &prefs.talk_key),
    )?;
    stay_awake(app, awake);
    if let Some(quick) = app.try_state::<Quick>()
        && let Ok(mut refused) = quick.refused.lock()
    {
        *refused = found;
    }
    match (prefs.quick || prefs.dictate, app.get_webview_window(QUICK)) {
        (true, None) => {
            let handle = app.clone();
            std::thread::spawn(move || create(&handle));
        }
        (false, Some(window)) => {
            let _ = window.destroy();
        }
        _ => {}
    }
    Ok(())
}

fn create(app: &AppHandle) -> Option<WebviewWindow> {
    WebviewWindowBuilder::new(app, QUICK, WebviewUrl::App("index.html".into()))
        .title("Genyxo")
        .inner_size(640.0, 220.0)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(cfg!(target_os = "macos"))
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .enable_clipboard_access()
        .disable_drag_drop_handler()
        .on_navigation(|url| bundled_or_development_origin(url, false))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .ok()
}

fn tell(app: &AppHandle, mode: &'static str) {
    if let Some(quick) = app.try_state::<Quick>()
        && let Ok(mut now) = quick.mode.lock()
    {
        *now = mode;
    }
    let _ = app.emit_to(EventTarget::webview_window(QUICK), EVENT, mode);
}

pub(crate) fn ask(app: &AppHandle) {
    let Some(window) = app.get_webview_window(QUICK) else {
        return;
    };
    let Some(quick) = app.try_state::<Quick>() else {
        return;
    };
    if quick.open.load(Ordering::Acquire) && window.is_focused().unwrap_or(false) {
        let _ = hide(app);
        give_back(quick.before.swap(0, Ordering::AcqRel));
        return;
    }
    let before = front();
    quick.before.store(before, Ordering::Release);
    place(&window, before, false);
    quick.open.store(true, Ordering::Release);
    let _ = window.set_ignore_cursor_events(false);
    let _ = window.set_focusable(true);
    tell(app, "ask");
    let _ = window.show();
    let _ = window.set_focus();
}

pub(crate) fn dictate(app: &AppHandle, key: Key) {
    let target = front();
    let (Some(window), Some(quick)) = (app.get_webview_window(QUICK), app.try_state::<Quick>())
    else {
        return;
    };
    quick.target.store(target, Ordering::Release);
    quick.open.store(true, Ordering::Release);
    let _ = window.set_focusable(false);
    let _ = window.set_ignore_cursor_events(true);
    place(&window, target, true);
    let secret = secret_field();
    tell(app, if secret { "secret" } else { "listen" });
    let _ = window.show();
    if secret {
        return;
    }
    let app = app.clone();
    until_released(key, move |end| tell(&app, end));
}

fn until_released(key: Key, then: impl FnOnce(&'static str) + Send + 'static) {
    std::thread::spawn(move || {
        let began = Instant::now();
        while down(key) && began.elapsed() < LONGEST {
            std::thread::sleep(Duration::from_millis(16));
        }
        then(if began.elapsed() < Duration::from_millis(300) {
            "short"
        } else {
            "finish"
        });
    });
}

pub(crate) fn talk(app: &AppHandle, key: Key) {
    if app.get_webview_window(PET).is_none() {
        return;
    }
    let app = app.clone();
    let tell = move |mode: &'static str| {
        let _ = app.emit_to(EventTarget::webview_window(PET), TALK, mode);
    };
    tell("start");
    until_released(key, tell);
}

fn hide(app: &AppHandle) -> Reply<()> {
    if let Some(quick) = app.try_state::<Quick>() {
        quick.open.store(false, Ordering::Release);
    }
    app.get_webview_window(QUICK)
        .ok_or(REFUSED)?
        .hide()
        .map_err(|_| REFUSED)
}

pub(crate) fn one_line(text: &str) -> Option<String> {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!line.is_empty() && line.len() <= MAX_TEXT && !line.chars().any(char::is_control))
        .then_some(line)
}

pub(crate) fn quick_page(window: &WebviewWindow) -> bool {
    window.label() == QUICK && packaged_origin(window)
}

#[tauri::command]
pub(crate) async fn desktop_quick_state(
    window: WebviewWindow,
    quick: State<'_, Quick>,
) -> Reply<&'static str> {
    if !quick_page(&window) {
        return Err(REFUSED);
    }
    if !quick.open.load(Ordering::Acquire) {
        return Ok("");
    }
    quick.mode.lock().map(|mode| *mode).map_err(|_| REFUSED)
}

#[tauri::command]
pub(crate) async fn desktop_quick_hide(
    app: AppHandle,
    window: WebviewWindow,
    quick: State<'_, Quick>,
) -> Reply<()> {
    if !quick_page(&window) {
        return Err(REFUSED);
    }
    let focused = window.is_focused().unwrap_or(false);
    hide(&app)?;
    let before = quick.before.swap(0, Ordering::AcqRel);
    if focused {
        give_back(before);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_quick_edit(window: WebviewWindow) -> Reply<()> {
    if !quick_page(&window) {
        return Err(REFUSED);
    }
    window
        .set_ignore_cursor_events(false)
        .and_then(|()| window.set_focusable(true))
        .and_then(|()| window.set_focus())
        .map_err(|_| REFUSED)
}

#[tauri::command]
pub(crate) async fn desktop_quick_type(
    window: WebviewWindow,
    quick: State<'_, Quick>,
    text: String,
) -> Reply<&'static str> {
    if !quick_page(&window) {
        return Err(REFUSED);
    }
    let text = one_line(&text).ok_or("invalid")?;
    let target = quick.target.load(Ordering::Acquire);
    crate::code_workspace::blocking(move || {
        let began = Instant::now();
        while modifiers_down() {
            if began.elapsed() > Duration::from_secs(3) {
                return Ok("held");
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let still = || front() == target;
        if target == 0 || !still() {
            return Ok("moved");
        }
        if secret_field() {
            return Ok("secret");
        }
        Ok(type_text(&text, still))
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_quick_send(
    app: AppHandle,
    window: WebviewWindow,
    quick: State<'_, Quick>,
    text: String,
) -> Reply<()> {
    if !quick_page(&window) || text.trim().is_empty() || text.len() > MAX_TEXT * 2 {
        return Err(REFUSED);
    }
    *quick.asked.lock().map_err(|_| REFUSED)? = Some(text);
    hide(&app)?;
    desktop_prefs::show_main(&app);
    app.emit_to("main", "desktop:asked", ())
        .map_err(|_| REFUSED)
}

#[tauri::command]
pub(crate) async fn desktop_quick_take(
    window: WebviewWindow,
    quick: State<'_, Quick>,
) -> Reply<Option<String>> {
    if !packaged_workspace_window(&window) || window.label() != "main" {
        return Err(REFUSED);
    }
    Ok(quick.asked.lock().map_err(|_| REFUSED)?.take())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn global_keys_need_a_modifier_or_a_spare_key() {
        assert_eq!(
            key("Ctrl+Alt+Space"),
            Some(Key {
                code: 0x20,
                held: CONTROL | ALT
            })
        );
        assert_eq!(
            key("F9"),
            Some(Key {
                code: 0x78,
                held: 0
            })
        );
        assert!(key("Alt+KeyD").is_some());
        for bad in [
            "KeyA",
            "Shift+KeyA",
            "Space",
            "Ctrl+Ctrl+KeyA",
            "Ctrl+Enter",
            "Win+KeyA",
            "F25",
            "",
        ] {
            assert!(key(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn dictated_text_is_one_line_and_never_presses_enter() {
        assert_eq!(one_line(" a\r\nb\tc ").as_deref(), Some("a b c"));
        assert!(one_line(" \n ").is_none());
        assert!(one_line(&"x".repeat(MAX_TEXT + 1)).is_none());
    }
}
