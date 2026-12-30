//! One small helper window for the quick question, dictation into another program and help
//! with text selected there. Nothing is recorded, read or typed unless the person presses the
//! key they chose.
use crate::{
    bundled_or_development_origin,
    desktop_prefs::{self, Prefs},
    os::{
        keys::{self, down, front, give_back, modifiers_down, place, secret_field, type_text},
        pointer::beside,
        selection,
    },
    packaged_origin, packaged_workspace_window,
    pet_window::PET,
};
use serde::Serialize;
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
const MAX_REPLACE: usize = 48_000;
const CARD: (f64, f64) = (440.0, 440.0);
const EDGE: f64 = 20.0;
const GAP: f64 = 14.0;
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
    selected: Mutex<Selected>,
    reading: AtomicBool,
}

#[derive(Clone, Default, Serialize)]
pub(crate) struct Selected {
    text: String,
    problem: &'static str,
    above: bool,
}

pub(crate) fn near(at: (f64, f64), area: [f64; 4], size: (f64, f64)) -> ((f64, f64), bool) {
    let [left, top, width, height] = area;
    let below = at.1 + GAP - EDGE;
    let over = at.1 - GAP + EDGE - size.1;
    let above = below + size.1 > top + height && at.1 - top > height / 2.0;
    let fit =
        |value: f64, start: f64, room: f64, own: f64| value.min(start + room - own).max(start);
    (
        (
            fit(at.0 - EDGE * 2.0, left, width, size.0),
            fit(if above { over } else { below }, top, height, size.1),
        ),
        above,
    )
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
        [
            wanted(prefs.quick, &prefs.quick_key),
            wanted(prefs.dictate, &prefs.dictate_key),
            wanted(prefs.talk, &prefs.talk_key),
            wanted(prefs.select, &prefs.select_key),
        ],
    )?;
    stay_awake(app, awake);
    if let Some(quick) = app.try_state::<Quick>()
        && let Ok(mut refused) = quick.refused.lock()
    {
        *refused = found;
    }
    let used = prefs.quick || prefs.dictate || prefs.select;
    match (used, app.get_webview_window(QUICK)) {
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

pub(crate) fn open(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if app.get_webview_window(QUICK).is_none() {
            create(&app);
        }
        ask(&app);
    });
}

fn released() -> bool {
    let began = Instant::now();
    while modifiers_down() {
        if began.elapsed() > Duration::from_secs(3) {
            return false;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    true
}

fn selected(window: &WebviewWindow, target: isize) -> Result<String, &'static str> {
    if secret_field() {
        return Err("secret");
    }
    let text = match selection::shown() {
        Some(text) => text,
        None if !released() => return Err("held"),
        None => selection::copied(selection::owner(window), || front() == target).ok_or("none")?,
    };
    let text: String = text
        .chars()
        .filter(|c| matches!(c, '\n' | '\t') || !c.is_control())
        .collect();
    if text.chars().count() > MAX_TEXT {
        return Err("long");
    }
    Ok(text)
}

pub(crate) fn select(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let (Some(window), Some(quick)) = (app.get_webview_window(QUICK), app.try_state::<Quick>())
        else {
            return;
        };
        if quick.reading.swap(true, Ordering::AcqRel) {
            return;
        }
        if quick.open.load(Ordering::Acquire) && window.is_focused().unwrap_or(false) {
            let _ = hide(&app);
            give_back(quick.before.swap(0, Ordering::AcqRel));
        } else {
            let target = front();
            let found = selected(&window, target);
            quick.before.store(target, Ordering::Release);
            quick.target.store(target, Ordering::Release);
            let above = beside(&window, CARD);
            if let Ok(mut kept) = quick.selected.lock() {
                *kept = match found {
                    Ok(text) => Selected {
                        text,
                        problem: "",
                        above,
                    },
                    Err(problem) => Selected {
                        text: String::new(),
                        problem,
                        above,
                    },
                };
            }
            quick.open.store(true, Ordering::Release);
            let _ = window.set_ignore_cursor_events(false);
            let _ = window.set_focusable(true);
            tell(&app, "select");
            let _ = window.show();
            let _ = window.set_focus();
        }
        quick.reading.store(false, Ordering::Release);
    });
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
        if !released() {
            return Ok("held");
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
pub(crate) async fn desktop_quick_selection(
    window: WebviewWindow,
    quick: State<'_, Quick>,
) -> Reply<Selected> {
    if !quick_page(&window) {
        return Err(REFUSED);
    }
    quick
        .selected
        .lock()
        .map(|mut kept| std::mem::take(&mut *kept))
        .map_err(|_| REFUSED)
}

#[tauri::command]
pub(crate) async fn desktop_quick_replace(
    app: AppHandle,
    window: WebviewWindow,
    quick: State<'_, Quick>,
    text: String,
) -> Reply<&'static str> {
    if !quick_page(&window) {
        return Err(REFUSED);
    }
    if text.is_empty()
        || text.len() > MAX_REPLACE
        || text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    {
        return Err("invalid");
    }
    let target = quick.target.load(Ordering::Acquire);
    hide(&app)?;
    give_back(target);
    let page = window.clone();
    let result = crate::code_workspace::blocking(move || {
        let still = || front() == target;
        let began = Instant::now();
        while target != 0 && !still() && began.elapsed() < Duration::from_secs(1) {
            std::thread::sleep(Duration::from_millis(20));
        }
        if target == 0 || !still() {
            return Ok("moved");
        }
        if !released() {
            return Ok("held");
        }
        std::thread::sleep(Duration::from_millis(60));
        if secret_field() {
            return Ok("secret");
        }
        Ok(selection::replace(selection::owner(&page), &text, still))
    })
    .await?;
    if result == "typed" {
        quick.before.store(0, Ordering::Release);
    } else {
        quick.open.store(true, Ordering::Release);
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(result)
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
    fn the_card_stays_on_the_screen() {
        let area = [0.0, 0.0, 1000.0, 800.0];
        let (spot, above) = near((300.0, 100.0), area, CARD);
        assert!(!above);
        assert_eq!(spot, (260.0, 94.0));
        let (spot, above) = near((990.0, 700.0), area, CARD);
        assert!(above);
        assert_eq!(spot, (560.0, 266.0));
        let (spot, _) = near((-50.0, 390.0), [-900.0, 0.0, 900.0, 800.0], CARD);
        assert_eq!(spot.0, -440.0);
    }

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
