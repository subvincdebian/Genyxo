//! Text selected in another program. The clipboard is used only when the program does not
//! show its selection, and its former content is put back.
use super::{
    hands::{application, read, text},
    keys::{front, may_type, type_text},
};
use objc2::{rc::autoreleasepool, runtime::ProtocolObject};
use objc2_app_kit::{
    NSPasteboard, NSPasteboardItem, NSPasteboardTypeString, NSPasteboardWriting,
    NSRunningApplication,
};
use objc2_core_graphics::{CGEvent, CGEventFlags, CGEventTapLocation};
use objc2_foundation::{NSArray, NSData, NSString};
use std::time::{Duration, Instant};
use tauri::WebviewWindow;

const COPY: u16 = 8;
const PASTE: u16 = 9;
const SHORT: usize = 400;
const LARGEST: usize = 64 * 1024 * 1024;
const TERMINALS: [&str; 6] = [
    "com.apple.Terminal",
    "com.googlecode.iterm2",
    "dev.warp.Warp-Stable",
    "com.mitchellh.ghostty",
    "net.kovidgoyal.kitty",
    "org.alacritty",
];
type Saved = Vec<Vec<(String, Vec<u8>)>>;

fn keep(board: &NSPasteboard) -> Option<Saved> {
    let mut total = 0;
    let mut saved = Saved::new();
    for item in board.pasteboardItems()?.iter() {
        let mut parts = Vec::new();
        for kind in item.types().iter() {
            if let Some(data) = item.dataForType(&kind) {
                total += data.len();
                if total > LARGEST {
                    return None;
                }
                parts.push((kind.to_string(), data.to_vec()));
            }
        }
        saved.push(parts);
    }
    Some(saved)
}

fn put(board: &NSPasteboard, saved: &Saved) -> bool {
    board.clearContents();
    let items: Vec<_> = saved
        .iter()
        .map(|parts| {
            let item = NSPasteboardItem::new();
            for (kind, bytes) in parts {
                item.setData_forType(&NSData::with_bytes(bytes), &NSString::from_str(kind));
            }
            item.setData_forType(
                &NSData::new(),
                &NSString::from_str("org.nspasteboard.TransientType"),
            );
            ProtocolObject::<dyn NSPasteboardWriting>::from_retained(item)
        })
        .collect();
    items.is_empty() || board.writeObjects(&NSArray::from_retained_slice(&items))
}

fn chord(code: u16) -> bool {
    for down in [true, false] {
        let Some(event) = CGEvent::new_keyboard_event(None, code, down) else {
            return false;
        };
        CGEvent::set_flags(Some(&event), CGEventFlags::MaskCommand);
        CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
    }
    true
}

pub(crate) fn owner(_: &WebviewWindow) -> isize {
    0
}

pub(crate) fn shown() -> Option<String> {
    let app = application(i32::try_from(front()).ok()?)?;
    let found = text(&*read(&app, "AXFocusedUIElement")?, "AXSelectedText");
    (!found.trim().is_empty()).then_some(found)
}

pub(crate) fn copied(_: isize, still: impl Fn() -> bool) -> Option<String> {
    autoreleasepool(|_| {
        let board = NSPasteboard::generalPasteboard();
        let saved = keep(&board)?;
        let before = board.changeCount();
        if !still() || !chord(COPY) {
            return None;
        }
        let began = Instant::now();
        while board.changeCount() == before {
            if began.elapsed() > Duration::from_millis(600) {
                return None;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        std::thread::sleep(Duration::from_millis(40));
        let text = board
            .stringForType(unsafe { NSPasteboardTypeString })
            .map(|text| text.to_string());
        put(&board, &saved);
        text.filter(|text| !text.trim().is_empty())
    })
}

fn written(text: &str) -> Saved {
    vec![vec![(
        unsafe { NSPasteboardTypeString }.to_string(),
        text.as_bytes().to_vec(),
    )]]
}

#[cfg(test)]
pub(crate) fn clipboard(_: isize, fresh: Option<&str>) -> Option<String> {
    autoreleasepool(|_| {
        let board = NSPasteboard::generalPasteboard();
        if let Some(text) = fresh {
            assert!(put(&board, &written(text)));
        }
        board
            .stringForType(unsafe { NSPasteboardTypeString })
            .map(|text| text.to_string())
    })
}

fn terminal() -> bool {
    i32::try_from(front())
        .ok()
        .and_then(NSRunningApplication::runningApplicationWithProcessIdentifier)
        .and_then(|app| app.bundleIdentifier())
        .is_some_and(|id| TERMINALS.contains(&id.to_string().as_str()))
}

pub(crate) fn replace(_: isize, text: &str, still: impl Fn() -> bool) -> &'static str {
    if !may_type() {
        return "access";
    }
    if !text.contains('\n') && text.encode_utf16().count() <= SHORT {
        return type_text(text, still);
    }
    if terminal() {
        return "blocked";
    }
    autoreleasepool(|_| {
        let board = NSPasteboard::generalPasteboard();
        let Some(saved) = keep(&board) else {
            return "blocked";
        };
        let ready = put(&board, &written(text));
        let count = board.changeCount();
        let result = if !ready {
            "blocked"
        } else if !still() {
            "moved"
        } else if chord(PASTE) {
            std::thread::sleep(Duration::from_millis(500));
            "typed"
        } else {
            "blocked"
        };
        if board.changeCount() == count {
            put(&board, &saved);
        }
        result
    })
}
