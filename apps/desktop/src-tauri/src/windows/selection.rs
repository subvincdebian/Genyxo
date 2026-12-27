//! Text selected in another program. The clipboard is used only when the program does not
//! show its selection, and its former content is put back.
use super::keys::strokes;
use std::time::{Duration, Instant};
use tauri::WebviewWindow;
use windows::{
    Win32::{
        Foundation::{HANDLE, HGLOBAL, HWND},
        System::{
            Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
            DataExchange::{
                CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData,
                GetClipboardFormatNameW, GetClipboardSequenceNumber, OpenClipboard,
                RegisterClipboardFormatW, SetClipboardData,
            },
            Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock},
        },
        UI::{
            Accessibility::{
                CUIAutomation, IUIAutomation, IUIAutomationTextPattern, UIA_TextPatternId,
            },
            Input::KeyboardAndMouse::{
                INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT,
                KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, SendInput, VIRTUAL_KEY, VK_CONTROL,
                VK_INSERT, VK_V,
            },
            WindowsAndMessaging::{GetClassNameW, GetForegroundWindow},
        },
    },
    core::w,
};

const TEXT: u32 = 13;
const LARGEST: usize = 64 * 1024 * 1024;
const SHORT: usize = 400;
const TERMINALS: [&str; 5] = [
    "ConsoleWindowClass",
    "CASCADIA_HOSTING_WINDOW_CLASS",
    "mintty",
    "PuTTY",
    "VirtualConsoleClass",
];
type Saved = Vec<(u32, Vec<u8>)>;

struct Board;

impl Board {
    fn open(owner: isize) -> Option<Self> {
        let owner = HWND(owner as *mut _);
        (0..20).find_map(|_| {
            if unsafe { OpenClipboard(Some(owner)) }.is_ok() {
                return Some(Self);
            }
            std::thread::sleep(Duration::from_millis(10));
            None
        })
    }

    fn bytes(format: u32) -> Option<Vec<u8>> {
        let memory = HGLOBAL(unsafe { GetClipboardData(format) }.ok()?.0);
        let size = unsafe { GlobalSize(memory) };
        let from = unsafe { GlobalLock(memory) };
        if from.is_null() {
            return None;
        }
        let bytes = unsafe { std::slice::from_raw_parts(from.cast::<u8>(), size) }.to_vec();
        let _ = unsafe { GlobalUnlock(memory) };
        Some(bytes)
    }

    fn keep(&self) -> Option<Saved> {
        let mut saved = Saved::new();
        let (mut format, mut seen, mut total) = (0, false, 0);
        loop {
            format = unsafe { EnumClipboardFormats(format) };
            if format == 0 {
                return (!seen || !saved.is_empty()).then_some(saved);
            }
            seen = true;
            if !plain_memory(format) {
                continue;
            }
            if let Some(bytes) = Self::bytes(format) {
                total += bytes.len();
                if total > LARGEST {
                    return None;
                }
                saved.push((format, bytes));
            }
        }
    }

    fn text(&self) -> Option<String> {
        let units: Vec<u16> = Self::bytes(TEXT)?
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .take_while(|unit| *unit != 0)
            .collect();
        Some(String::from_utf16_lossy(&units))
    }

    fn put(&self, all: &Saved) -> bool {
        if unsafe { EmptyClipboard() }.is_err() {
            return false;
        }
        let mut whole = true;
        for (format, bytes) in all {
            whole &= store(*format, bytes).is_some();
        }
        if !all.is_empty() {
            let quiet = unsafe {
                RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"))
            };
            let _ = store(quiet, &[0; 4]);
        }
        whole
    }
}

impl Drop for Board {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

fn store(format: u32, bytes: &[u8]) -> Option<()> {
    unsafe {
        let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1)).ok()?;
        let to = GlobalLock(memory);
        if to.is_null() {
            return None;
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), to.cast::<u8>(), bytes.len());
        let _ = GlobalUnlock(memory);
        SetClipboardData(format, Some(HANDLE(memory.0))).ok()?;
    }
    Some(())
}

fn plain_memory(format: u32) -> bool {
    if [2, 3, 9, 14].contains(&format) || (0x80..0x400).contains(&format) {
        return false;
    }
    if format < 0xc000 {
        return true;
    }
    let mut name = [0; 64];
    let length = unsafe { GetClipboardFormatNameW(format, &mut name) };
    let name = String::from_utf16_lossy(&name[..usize::try_from(length).unwrap_or(0)]);
    !["DataObject", "Ole Private Data"].contains(&name.as_str())
}

fn chord(code: VIRTUAL_KEY) -> bool {
    let key = |code: VIRTUAL_KEY, up: bool| {
        let mut flags = KEYBD_EVENT_FLAGS(0);
        if code == VK_INSERT {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        if up {
            flags |= KEYEVENTF_KEYUP;
        }
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: code,
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        }
    };
    let all = [
        key(VK_CONTROL, false),
        key(code, false),
        key(code, true),
        key(VK_CONTROL, true),
    ];
    unsafe { SendInput(&all, size_of::<INPUT>() as i32) as usize == all.len() }
}

pub(crate) fn owner(window: &WebviewWindow) -> isize {
    window.hwnd().map_or(0, |hwnd| hwnd.0 as isize)
}

pub(crate) fn shown() -> Option<String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let automation: IUIAutomation =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
        let pattern: IUIAutomationTextPattern = automation
            .GetFocusedElement()
            .ok()?
            .GetCurrentPatternAs(UIA_TextPatternId)
            .ok()?;
        let ranges = pattern.GetSelection().ok()?;
        let text = (0..ranges.Length().ok()?)
            .filter_map(|index| ranges.GetElement(index).ok()?.GetText(100_000).ok())
            .map(|part| part.to_string())
            .collect::<Vec<_>>()
            .join("\n");
        (!text.trim().is_empty()).then(|| text.replace("\r\n", "\n").replace('\r', "\n"))
    }
}

pub(crate) fn copied(owner: isize, still: impl Fn() -> bool) -> Option<String> {
    let saved = Board::open(owner)?.keep()?;
    let before = unsafe { GetClipboardSequenceNumber() };
    if !still() || !chord(VK_INSERT) {
        return None;
    }
    let began = Instant::now();
    while unsafe { GetClipboardSequenceNumber() } == before {
        if began.elapsed() > Duration::from_millis(600) {
            return None;
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    std::thread::sleep(Duration::from_millis(40));
    let board = Board::open(owner)?;
    let text = board.text();
    board.put(&saved);
    text.filter(|text| !text.trim().is_empty())
        .map(|text| text.replace("\r\n", "\n"))
}

fn written(text: &str) -> Saved {
    let units = text.replace('\n', "\r\n");
    let bytes = units
        .encode_utf16()
        .chain([0])
        .flat_map(u16::to_le_bytes)
        .collect();
    vec![(TEXT, bytes)]
}

#[cfg(test)]
pub(crate) fn clipboard(owner: isize, fresh: Option<&str>) -> Option<String> {
    let board = Board::open(owner)?;
    if let Some(text) = fresh {
        assert!(board.put(&written(text)));
    }
    board.text()
}

fn terminal() -> bool {
    let mut name = [0; 64];
    let length = unsafe { GetClassNameW(GetForegroundWindow(), &mut name) };
    let name = String::from_utf16_lossy(&name[..usize::try_from(length).unwrap_or(0)]);
    TERMINALS.contains(&name.as_str())
}

pub(crate) fn replace(owner: isize, text: &str, still: impl Fn() -> bool) -> &'static str {
    if !text.contains('\n') && strokes(text, 0).len() <= SHORT * 2 {
        return super::keys::type_text(text, still);
    }
    if terminal() {
        return "blocked";
    }
    let Some(saved) = Board::open(owner).and_then(|board| board.keep()) else {
        return "blocked";
    };
    let ready = Board::open(owner).is_some_and(|board| board.put(&written(text)));
    let ours = unsafe { GetClipboardSequenceNumber() };
    let result = if !ready {
        "blocked"
    } else if !still() {
        "moved"
    } else if chord(VK_V) {
        std::thread::sleep(Duration::from_millis(500));
        "typed"
    } else {
        "blocked"
    };
    if unsafe { GetClipboardSequenceNumber() } == ours
        && let Some(board) = Board::open(owner)
    {
        board.put(&saved);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_memory_is_kept_from_the_clipboard() {
        assert!(plain_memory(TEXT));
        assert!(plain_memory(8));
        assert!(plain_memory(15));
        assert!(!plain_memory(2));
        assert!(!plain_memory(14));
        assert!(!plain_memory(0x81));
    }
}
