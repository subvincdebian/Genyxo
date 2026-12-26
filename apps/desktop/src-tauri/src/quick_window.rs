//! One small helper window for the quick question and for dictation into another program.
//! Nothing is recorded or typed unless the person holds the key they chose.
use crate::{
    bundled_or_development_origin,
    desktop_prefs::{self, Prefs},
    packaged_origin, packaged_workspace_window,
};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering},
        mpsc::{Receiver, Sender, channel},
    },
    time::{Duration, Instant},
};
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, webview::NewWindowResponse,
};
use windows::Win32::{
    Foundation::{HWND, LPARAM, WPARAM},
    Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow},
    System::{
        Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
        Power::{ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SetThreadExecutionState},
        Threading::GetCurrentThreadId,
    },
    UI::{
        Accessibility::{CUIAutomation, IUIAutomation},
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, HOT_KEY_MODIFIERS, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
            KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT,
            RegisterHotKey, SendInput, UnregisterHotKey, VIRTUAL_KEY, VK_CONTROL, VK_LWIN, VK_MENU,
            VK_RWIN, VK_SHIFT,
        },
        WindowsAndMessaging::{
            GetForegroundWindow, GetMessageW, MSG, PM_NOREMOVE, PeekMessageW, PostThreadMessageW,
            WM_APP, WM_HOTKEY,
        },
    },
};

pub(crate) const QUICK: &str = "quick";
const EVENT: &str = "desktop:quick";
const REFUSED: &str = "quick-unavailable";
const ASK: i32 = 1;
const DICTATE: i32 = 2;
const LONGEST: Duration = Duration::from_secs(120);
const MAX_TEXT: usize = 12_000;
type Reply<T> = Result<T, &'static str>;

enum Order {
    Keys(Option<Key>, Option<Key>, Sender<Vec<&'static str>>),
    Awake(bool),
}

#[derive(Default)]
pub(crate) struct Quick {
    thread: AtomicU32,
    orders: Mutex<Option<Sender<Order>>>,
    refused: Mutex<Vec<&'static str>>,
    target: AtomicIsize,
    open: AtomicBool,
    mode: Mutex<&'static str>,
    asked: Mutex<Option<String>>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Key {
    code: u16,
    held: u32,
}

pub(crate) fn key(text: &str) -> Option<Key> {
    let mut parts = text.split('+').collect::<Vec<_>>();
    let name = parts.pop()?;
    let mut held = 0;
    for part in parts {
        let flag = match part {
            "Ctrl" => MOD_CONTROL,
            "Alt" => MOD_ALT,
            "Shift" => MOD_SHIFT,
            _ => return None,
        };
        if held & flag.0 != 0 {
            return None;
        }
        held |= flag.0;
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
    let enough = held & (MOD_CONTROL.0 | MOD_ALT.0) != 0;
    (alone || enough).then_some(Key { code, held })
}

fn register(id: i32, name: &'static str, key: Option<Key>, refused: &mut Vec<&'static str>) {
    let _ = unsafe { UnregisterHotKey(None, id) };
    if let Some(key) = key
        && unsafe {
            RegisterHotKey(
                None,
                id,
                HOT_KEY_MODIFIERS(key.held) | MOD_NOREPEAT,
                u32::from(key.code),
            )
        }
        .is_err()
    {
        refused.push(name);
    }
}

fn serve(app: &AppHandle, orders: &Receiver<Order>) {
    let mut hold = None;
    let mut message = MSG::default();
    while unsafe { GetMessageW(&mut message, None, 0, 0) }.0 > 0 {
        match message.message {
            WM_APP => {
                while let Ok(order) = orders.try_recv() {
                    match order {
                        Order::Keys(ask, dictate, reply) => {
                            let mut refused = Vec::new();
                            register(ASK, "quick", ask, &mut refused);
                            register(DICTATE, "dictate", dictate, &mut refused);
                            hold = dictate;
                            let _ = reply.send(refused);
                        }
                        Order::Awake(on) => {
                            let mut state = ES_CONTINUOUS;
                            if on {
                                state |= ES_SYSTEM_REQUIRED;
                            }
                            unsafe { SetThreadExecutionState(state) };
                        }
                    }
                }
            }
            WM_HOTKEY if message.wParam.0 as i32 == ASK => ask(app),
            WM_HOTKEY if message.wParam.0 as i32 == DICTATE => {
                if let Some(key) = hold {
                    dictate(app, key);
                }
            }
            _ => {}
        }
    }
}

fn order(app: &AppHandle, order: Order) -> Reply<()> {
    let quick = app.try_state::<Quick>().ok_or(REFUSED)?;
    let mut orders = quick.orders.lock().map_err(|_| REFUSED)?;
    if orders.is_none() {
        let (send, receive) = channel();
        let (ready, started) = channel();
        let handle = app.clone();
        std::thread::Builder::new()
            .name("genyxo-keys".into())
            .spawn(move || {
                let mut message = MSG::default();
                let _ = unsafe { PeekMessageW(&mut message, None, WM_APP, WM_APP, PM_NOREMOVE) };
                let _ = ready.send(unsafe { GetCurrentThreadId() });
                serve(&handle, &receive);
            })
            .map_err(|_| REFUSED)?;
        quick
            .thread
            .store(started.recv().map_err(|_| REFUSED)?, Ordering::Release);
        *orders = Some(send);
    }
    orders
        .as_ref()
        .ok_or(REFUSED)?
        .send(order)
        .map_err(|_| REFUSED)?;
    unsafe {
        PostThreadMessageW(
            quick.thread.load(Ordering::Acquire),
            WM_APP,
            WPARAM(0),
            LPARAM(0),
        )
    }
    .map_err(|_| REFUSED)
}

pub(crate) fn stay_awake(app: &AppHandle, on: bool) {
    let _ = order(app, Order::Awake(on));
}

pub(crate) fn refused(app: &AppHandle) -> Vec<&'static str> {
    app.try_state::<Quick>()
        .and_then(|quick| quick.refused.lock().ok().map(|list| list.clone()))
        .unwrap_or_default()
}

pub(crate) fn apply(app: &AppHandle, prefs: &Prefs, awake: bool) -> Reply<()> {
    let wanted = |on: bool, text: &str| on.then(|| key(text)).flatten();
    let (reply, answer) = channel();
    order(
        app,
        Order::Keys(
            wanted(prefs.quick, &prefs.quick_key),
            wanted(prefs.dictate, &prefs.dictate_key),
            reply,
        ),
    )?;
    order(app, Order::Awake(awake))?;
    let found = answer
        .recv_timeout(Duration::from_secs(2))
        .map_err(|_| REFUSED)?;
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

fn place(window: &WebviewWindow, near: HWND, low: bool) -> Option<()> {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    unsafe { GetMonitorInfoW(MonitorFromWindow(near, MONITOR_DEFAULTTONEAREST), &mut info) }
        .ok()
        .ok()?;
    let area = info.rcWork;
    window
        .set_position(PhysicalPosition::new(area.left, area.top))
        .ok()?;
    let scale = window.scale_factor().ok()?;
    let width = ((640.0 * scale) as i32).min(area.right - area.left);
    let height = ((220.0 * scale) as i32).min(area.bottom - area.top);
    window
        .set_size(PhysicalSize::new(
            u32::try_from(width).ok()?,
            u32::try_from(height).ok()?,
        ))
        .ok()?;
    let left = area.left + (area.right - area.left - width) / 2;
    let top = if low {
        area.bottom - height - (24.0 * scale) as i32
    } else {
        area.top + (area.bottom - area.top) / 4
    };
    window.set_position(PhysicalPosition::new(left, top)).ok()
}

fn tell(app: &AppHandle, mode: &'static str) {
    if let Some(quick) = app.try_state::<Quick>()
        && let Ok(mut now) = quick.mode.lock()
    {
        *now = mode;
    }
    let _ = app.emit_to(EventTarget::webview_window(QUICK), EVENT, mode);
}

fn ask(app: &AppHandle) {
    let Some(window) = app.get_webview_window(QUICK) else {
        return;
    };
    let Some(quick) = app.try_state::<Quick>() else {
        return;
    };
    if quick.open.load(Ordering::Acquire) && window.is_focused().unwrap_or(false) {
        let _ = hide(app);
        return;
    }
    place(&window, unsafe { GetForegroundWindow() }, false);
    quick.open.store(true, Ordering::Release);
    let _ = window.set_ignore_cursor_events(false);
    let _ = window.set_focusable(true);
    tell(app, "ask");
    let _ = window.show();
    let _ = window.set_focus();
}

fn secret_field() -> bool {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let automation: windows::core::Result<IUIAutomation> =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER);
        automation
            .and_then(|automation| automation.GetFocusedElement())
            .and_then(|element| element.CurrentIsPassword())
            .map_or(true, |secret| secret.as_bool())
    }
}

fn down(code: u16) -> bool {
    unsafe { GetAsyncKeyState(i32::from(code)) < 0 }
}

fn dictate(app: &AppHandle, key: Key) {
    let target = unsafe { GetForegroundWindow() };
    let (Some(window), Some(quick)) = (app.get_webview_window(QUICK), app.try_state::<Quick>())
    else {
        return;
    };
    quick.target.store(target.0 as isize, Ordering::Release);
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
    std::thread::spawn(move || {
        let began = Instant::now();
        while down(key.code) && began.elapsed() < LONGEST {
            std::thread::sleep(Duration::from_millis(16));
        }
        tell(
            &app,
            if began.elapsed() < Duration::from_millis(300) {
                "short"
            } else {
                "finish"
            },
        );
    });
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

fn strokes(text: &str) -> Vec<INPUT> {
    let press = |unit: u16, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(0),
                wScan: unit,
                dwFlags: if up {
                    KEYEVENTF_UNICODE | KEYEVENTF_KEYUP
                } else {
                    KEYEVENTF_UNICODE
                },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    text.encode_utf16()
        .flat_map(|unit| [press(unit, false), press(unit, true)])
        .collect()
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
pub(crate) async fn desktop_quick_hide(app: AppHandle, window: WebviewWindow) -> Reply<()> {
    if !quick_page(&window) {
        return Err(REFUSED);
    }
    hide(&app)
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
        while [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
            .iter()
            .any(|key| down(key.0))
        {
            if began.elapsed() > Duration::from_secs(3) {
                return Ok("held");
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let still = || unsafe { GetForegroundWindow() }.0 as isize == target;
        if target == 0 || !still() {
            return Ok("moved");
        }
        if secret_field() {
            return Ok("secret");
        }
        for part in strokes(&text).chunks(64) {
            if !still() {
                return Ok("moved");
            }
            if unsafe { SendInput(part, size_of::<INPUT>() as i32) } as usize != part.len() {
                return Ok("blocked");
            }
        }
        Ok("typed")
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
                held: MOD_CONTROL.0 | MOD_ALT.0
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
        let sent = strokes("ё😀");
        assert_eq!(sent.len(), 6);
        assert!(
            sent.iter()
                .all(|input| unsafe { input.Anonymous.ki.wVk.0 } == 0)
        );
    }
}
