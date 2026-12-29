use super::pointer::{monitor_under_cursor, work_area};
use crate::quick_window::{
    ALT, CONTROL, Key, Quick, REFUSED, Reply, SHIFT, ask, dictate, select, talk,
};
use global_hotkey::{
    GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState,
    hotkey::{Code, HotKey, Modifiers},
};
use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication, NSWorkspace};
use objc2_core_foundation::{
    CFBoolean, CFDictionary, CFString, kCFBooleanTrue, kCFTypeDictionaryKeyCallBacks,
    kCFTypeDictionaryValueCallBacks,
};
use objc2_core_graphics::{
    CGEvent, CGEventFlags, CGEventSource, CGEventSourceStateID, CGEventTapLocation,
};
use std::{
    process::{Child, Command, Stdio},
    str::FromStr,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::Duration,
};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewWindow};

static HOLDING: AtomicBool = AtomicBool::new(false);
const PART: usize = 20;

pub(crate) const ASK_KEYS: &str = "Alt+Space";
pub(crate) const DICTATE_KEYS: &str = "Alt+Shift+KeyD";
pub(crate) const TALK_KEYS: &str = "Alt+Shift+KeyG";
pub(crate) const SELECT_KEYS: &str = "Alt+Shift+KeyW";

#[derive(Default)]
struct Bound {
    manager: Option<GlobalHotKeyManager>,
    ask: Option<HotKey>,
    dictate: Option<(HotKey, Key)>,
    talk: Option<(HotKey, Key)>,
    select: Option<HotKey>,
}

#[derive(Default)]
pub(crate) struct Keys {
    bound: Mutex<Bound>,
    awake: Mutex<Option<Child>>,
}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    static kAXTrustedCheckOptionPrompt: &'static CFString;
    fn AXIsProcessTrustedWithOptions(options: Option<&CFDictionary>) -> u8;
}

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    fn IsSecureEventInputEnabled() -> u8;
}

fn hot(key: Key) -> Option<HotKey> {
    let code = match key.code {
        0x30..=0x39 => format!("Digit{}", char::from(u8::try_from(key.code).ok()?)),
        0x41..=0x5a => format!("Key{}", char::from(u8::try_from(key.code).ok()?)),
        0x70..=0x87 => format!("F{}", key.code - 0x6f),
        0x20 => "Space".into(),
        0xc0 => "Backquote".into(),
        _ => return None,
    };
    let mut held = Modifiers::empty();
    for (flag, modifier) in [
        (CONTROL, Modifiers::SUPER),
        (ALT, Modifiers::ALT),
        (SHIFT, Modifiers::SHIFT),
    ] {
        if key.held & flag != 0 {
            held |= modifier;
        }
    }
    Some(HotKey::new(Some(held), Code::from_str(&code).ok()?))
}

fn pressed(app: &AppHandle, event: GlobalHotKeyEvent) {
    let Some(quick) = app.try_state::<Quick>() else {
        return;
    };
    let (asked, marked, spoken) = {
        let Ok(bound) = quick.keys.bound.lock() else {
            return;
        };
        let held = |bound: Option<(HotKey, Key)>| {
            bound
                .filter(|(key, _)| key.id() == event.id())
                .map(|(_, key)| key)
        };
        (
            bound.ask.is_some_and(|key| key.id() == event.id()),
            bound.select.is_some_and(|key| key.id() == event.id()),
            held(bound.dictate)
                .map(|key| (key, false))
                .or_else(|| held(bound.talk).map(|key| (key, true))),
        )
    };
    match (event.state(), spoken) {
        (HotKeyState::Released, Some(_)) => HOLDING.store(false, Ordering::Release),
        (HotKeyState::Pressed, Some((key, to_pet))) => {
            HOLDING.store(true, Ordering::Release);
            if to_pet {
                talk(app, key);
            } else {
                dictate(app, key);
            }
        }
        (HotKeyState::Pressed, None) if asked => ask(app),
        (HotKeyState::Pressed, None) if marked => select(app),
        _ => {}
    }
}

fn bind(
    app: &AppHandle,
    [ask, dictate, talk, select]: [Option<Key>; 4],
) -> Option<Vec<&'static str>> {
    let quick = app.try_state::<Quick>()?;
    let mut bound = quick.keys.bound.lock().ok()?;
    if bound.manager.is_none() {
        bound.manager = Some(GlobalHotKeyManager::new().ok()?);
        let app = app.clone();
        GlobalHotKeyEvent::set_event_handler(Some(move |event| pressed(&app, event)));
    }
    let old = [
        bound.ask.take(),
        bound.dictate.take().map(|(key, _)| key),
        bound.talk.take().map(|(key, _)| key),
        bound.select.take(),
    ];
    let manager = bound.manager.as_ref()?;
    for key in old.into_iter().flatten() {
        let _ = manager.unregister(key);
    }
    let mut refused = Vec::new();
    let mut register = |name, key: Option<Key>| {
        let key = key?;
        let found = hot(key).filter(|hot| manager.register(*hot).is_ok());
        if found.is_none() {
            refused.push(name);
        }
        found.map(|hot| (hot, key))
    };
    let (ask, dictate, talk, select) = (
        register("quick", ask),
        register("dictate", dictate),
        register("talk", talk),
        register("select", select),
    );
    bound.ask = ask.map(|(key, _)| key);
    bound.dictate = dictate;
    bound.talk = talk;
    bound.select = select.map(|(key, _)| key);
    Some(refused)
}

pub(crate) fn listen(app: &AppHandle, keys: [Option<Key>; 4]) -> Reply<Vec<&'static str>> {
    let (send, receive) = mpsc::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = send.send(bind(&handle, keys));
    })
    .map_err(|_| REFUSED)?;
    receive
        .recv_timeout(Duration::from_secs(2))
        .ok()
        .flatten()
        .ok_or(REFUSED)
}

pub(crate) fn stay_awake(app: &AppHandle, on: bool) {
    let Some(quick) = app.try_state::<Quick>() else {
        return;
    };
    let Ok(mut awake) = quick.keys.awake.lock() else {
        return;
    };
    if on && awake.is_none() {
        *awake = Command::new("/usr/bin/caffeinate")
            .args(["-i", "-w", &std::process::id().to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .ok();
    } else if !on && let Some(mut child) = awake.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

pub(crate) fn front() -> isize {
    NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .and_then(|app| isize::try_from(app.processIdentifier()).ok())
        .unwrap_or(0)
}

pub(crate) fn give_back(target: isize) {
    if let Ok(pid) = i32::try_from(target)
        && pid > 0
        && pid.cast_unsigned() != std::process::id()
        && let Some(app) = NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
    {
        app.activateWithOptions(NSApplicationActivationOptions::empty());
    }
}

pub(crate) fn place(window: &WebviewWindow, _: isize, low: bool) -> Option<()> {
    let (start, room) = work_area(&monitor_under_cursor(window)?);
    let width = 640.0_f64.min(room.width);
    let height = 220.0_f64.min(room.height);
    window.set_size(LogicalSize::new(width, height)).ok()?;
    let top = if low {
        start.y + room.height - height - 24.0
    } else {
        start.y + room.height / 4.0
    };
    window
        .set_position(LogicalPosition::new(
            start.x + (room.width - width) / 2.0,
            top,
        ))
        .ok()
}

pub(crate) fn secret_field() -> bool {
    unsafe { IsSecureEventInputEnabled() != 0 }
}

pub(crate) fn down(_: Key) -> bool {
    HOLDING.load(Ordering::Acquire)
}

pub(crate) fn modifiers_down() -> bool {
    CGEventSource::flags_state(CGEventSourceStateID::CombinedSessionState).intersects(
        CGEventFlags::MaskCommand
            | CGEventFlags::MaskAlternate
            | CGEventFlags::MaskControl
            | CGEventFlags::MaskShift,
    )
}

pub(crate) fn may_type() -> bool {
    unsafe {
        let mut keys = [std::ptr::from_ref(kAXTrustedCheckOptionPrompt).cast()];
        let mut values = [kCFBooleanTrue
            .map_or(std::ptr::null(), std::ptr::from_ref::<CFBoolean>)
            .cast()];
        let options = CFDictionary::new(
            None,
            keys.as_mut_ptr(),
            values.as_mut_ptr(),
            1,
            &raw const kCFTypeDictionaryKeyCallBacks,
            &raw const kCFTypeDictionaryValueCallBacks,
        );
        AXIsProcessTrustedWithOptions(options.as_deref()) != 0
    }
}

fn parts(text: &str) -> Vec<Vec<u16>> {
    let mut found: Vec<Vec<u16>> = Vec::new();
    for symbol in text.chars() {
        let mut buffer = [0; 2];
        let units = symbol.encode_utf16(&mut buffer);
        match found.last_mut() {
            Some(last) if last.len() + units.len() <= PART => last.extend_from_slice(units),
            _ => found.push(units.to_vec()),
        }
    }
    found
}

pub(crate) fn type_text(text: &str, still: impl Fn() -> bool) -> &'static str {
    if !may_type() {
        return "access";
    }
    for part in parts(text) {
        if !still() {
            return "moved";
        }
        for down in [true, false] {
            let Some(event) = CGEvent::new_keyboard_event(None, 0, down) else {
                return "blocked";
            };
            CGEvent::set_flags(Some(&event), CGEventFlags::empty());
            unsafe {
                CGEvent::keyboard_set_unicode_string(Some(&event), part.len() as _, part.as_ptr());
            }
            CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
        }
        std::thread::sleep(Duration::from_millis(4));
    }
    "typed"
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::quick_window::key;

    #[test]
    fn typed_text_is_split_without_breaking_a_symbol() {
        let text = format!("{}😀ё", "x".repeat(PART - 1));
        let found = parts(&text);
        assert_eq!(found.len(), 2);
        assert_eq!(String::from_utf16(&found.concat()).unwrap(), text);
    }

    #[test]
    fn the_main_modifier_is_command() {
        let found = hot(key("Ctrl+Shift+KeyD").unwrap()).unwrap();
        assert!(found.matches(Modifiers::SUPER | Modifiers::SHIFT, Code::KeyD));
        assert!(hot(key("F9").unwrap()).is_some());
        assert!(hot(key("Pause").unwrap()).is_none());
    }
}
