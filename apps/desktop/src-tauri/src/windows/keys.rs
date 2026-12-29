use crate::quick_window::{Key, Quick, REFUSED, Reply, ask, dictate, select, talk};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicU32, Ordering},
        mpsc::{Receiver, Sender, channel},
    },
    time::Duration,
};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};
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
            KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOD_NOREPEAT, RegisterHotKey, SendInput,
            UnregisterHotKey, VIRTUAL_KEY, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
        },
        WindowsAndMessaging::{
            GetForegroundWindow, GetMessageW, MSG, PM_NOREMOVE, PeekMessageW, PostThreadMessageW,
            WM_APP, WM_HOTKEY,
        },
    },
};

const ASK: i32 = 1;
const DICTATE: i32 = 2;
const TALK: i32 = 3;
const SELECT: i32 = 4;

enum Order {
    Keys([Option<Key>; 4], Sender<Vec<&'static str>>),
    Awake(bool),
}

pub(crate) const ASK_KEYS: &str = "Ctrl+Alt+Space";
pub(crate) const DICTATE_KEYS: &str = "Ctrl+Alt+KeyD";
pub(crate) const TALK_KEYS: &str = "Ctrl+Alt+KeyG";
pub(crate) const SELECT_KEYS: &str = "Ctrl+Alt+KeyW";

#[derive(Default)]
pub(crate) struct Keys {
    thread: AtomicU32,
    orders: Mutex<Option<Sender<Order>>>,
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
    let mut speak = None;
    let mut message = MSG::default();
    while unsafe { GetMessageW(&mut message, None, 0, 0) }.0 > 0 {
        match message.message {
            WM_APP => {
                while let Ok(order) = orders.try_recv() {
                    match order {
                        Order::Keys([ask, dictate, talk, select], reply) => {
                            let mut refused = Vec::new();
                            register(ASK, "quick", ask, &mut refused);
                            register(DICTATE, "dictate", dictate, &mut refused);
                            register(TALK, "talk", talk, &mut refused);
                            register(SELECT, "select", select, &mut refused);
                            hold = dictate;
                            speak = talk;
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
            WM_HOTKEY if message.wParam.0 as i32 == SELECT => select(app),
            WM_HOTKEY if message.wParam.0 as i32 == DICTATE => {
                if let Some(key) = hold {
                    dictate(app, key);
                }
            }
            WM_HOTKEY if message.wParam.0 as i32 == TALK => {
                if let Some(key) = speak {
                    talk(app, key);
                }
            }
            _ => {}
        }
    }
}

fn order(app: &AppHandle, order: Order) -> Reply<()> {
    let quick = app.try_state::<Quick>().ok_or(REFUSED)?;
    let mut orders = quick.keys.orders.lock().map_err(|_| REFUSED)?;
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
            .keys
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
            quick.keys.thread.load(Ordering::Acquire),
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

pub(crate) fn listen(app: &AppHandle, keys: [Option<Key>; 4]) -> Reply<Vec<&'static str>> {
    let (reply, answer) = channel();
    order(app, Order::Keys(keys, reply))?;
    answer
        .recv_timeout(Duration::from_secs(2))
        .map_err(|_| REFUSED)
}

pub(crate) fn give_back(_: isize) {}

pub(crate) fn front() -> isize {
    unsafe { GetForegroundWindow() }.0 as isize
}

pub(crate) fn place(window: &WebviewWindow, near: isize, low: bool) -> Option<()> {
    let near = HWND(near as *mut _);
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

pub(crate) fn secret_field() -> bool {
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

fn pressed(code: u16) -> bool {
    unsafe { GetAsyncKeyState(i32::from(code)) < 0 }
}

pub(crate) fn down(key: Key) -> bool {
    pressed(key.code)
}

pub(crate) fn modifiers_down() -> bool {
    [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
        .iter()
        .any(|key| pressed(key.0))
}

pub(crate) fn strokes(text: &str, mark: usize) -> Vec<INPUT> {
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
                dwExtraInfo: mark,
            },
        },
    };
    text.encode_utf16()
        .flat_map(|unit| [press(unit, false), press(unit, true)])
        .collect()
}

pub(crate) fn type_text(text: &str, still: impl Fn() -> bool) -> &'static str {
    for part in strokes(text, 0).chunks(64) {
        if !still() {
            return "moved";
        }
        if unsafe { SendInput(part, size_of::<INPUT>() as i32) } as usize != part.len() {
            return "blocked";
        }
    }
    "typed"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typed_text_never_presses_a_named_key() {
        let sent = strokes("ё😀", 0);
        assert_eq!(sent.len(), 6);
        assert!(
            sent.iter()
                .all(|input| unsafe { input.Anonymous.ki.wVk.0 } == 0)
        );
    }
}
