//! Single-use, memory-only move of a bounded, read-only local preview into a fresh Code window.
use crate::{
    bundled_or_development_origin,
    menu_window::{
        BACKGROUND, CODE, MenuLease, create_code, focus, still_foreground, trusted_owner,
    },
};
use serde::{Deserialize, Serialize};
use std::{
    sync::{Mutex, mpsc},
    time::Duration,
};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use windows::{
    Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            IDCANCEL, IDOK, IsWindow, MB_DEFBUTTON2, MB_ICONQUESTION, MB_OKCANCEL,
            MB_SETFOREGROUND, MessageBoxW,
        },
    },
    core::{PCWSTR, w},
};

const FAILED: &str = "Local preview could not be moved";
const SOURCE: &str = "Move preview: source unavailable";
const INVALID: &str = "Move preview: invalid local preview";
const DIALOG: &str = "Move preview: confirmation unavailable";
const TIMEOUT: &str = "Move preview: Code window did not acknowledge";
const MAX_TEXT_UNITS: usize = 48 * 1024;
const MAX_TEXT_BYTES: usize = 3 * MAX_TEXT_UNITS;
const DEADLINE: Duration = Duration::from_secs(12);

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum PreviewView {
    File,
    Html,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Preview {
    view: PreviewView,
    name: String,
    text: String,
    shortened: bool,
}

impl Preview {
    fn valid(&self) -> bool {
        if self.name.is_empty()
            || self.name.len() > 255 * 3
            || self.name.encode_utf16().count() > 255
            || matches!(self.name.as_str(), "." | "..")
            || self.name.chars().any(|c| {
                c.is_control()
                    || matches!(
                        c,
                        '/' | '\\' | ':' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'
                    )
            })
        {
            return false;
        }
        if matches!(self.view, PreviewView::Html) {
            let name = self.name.to_ascii_lowercase();
            if !name.ends_with(".htm") && !name.ends_with(".html") {
                return false;
            }
        }
        self.text.len() <= MAX_TEXT_BYTES
            && self.text.encode_utf16().count() <= MAX_TEXT_UNITS
            && !self
                .text
                .chars()
                .any(|c| c < ' ' && !matches!(c, '\t' | '\r' | '\n'))
    }
}

#[derive(Serialize)]
pub(crate) struct ReceivedPreview {
    receipt: u32,
    preview: Preview,
}

struct Pending {
    receipt: u32,
    preview: Option<Preview>,
    ack: Option<mpsc::SyncSender<()>>,
}

#[derive(Default)]
struct Slot {
    generation: u32,
    pending: Option<Pending>,
}

impl Slot {
    fn stage(&mut self, preview: Preview) -> Result<(u32, mpsc::Receiver<()>), &'static str> {
        if self.pending.is_some() {
            return Err(FAILED);
        }
        self.generation = self.generation.checked_add(1).ok_or(FAILED)?;
        let (ack, receiver) = mpsc::sync_channel(1);
        self.pending = Some(Pending {
            receipt: self.generation,
            preview: Some(preview),
            ack: Some(ack),
        });
        Ok((self.generation, receiver))
    }

    fn receive(&mut self) -> Option<ReceivedPreview> {
        let pending = self.pending.as_mut()?;
        Some(ReceivedPreview {
            receipt: pending.receipt,
            preview: pending.preview.take()?,
        })
    }

    fn confirm(&mut self, receipt: u32) -> Result<(), &'static str> {
        let pending = self.pending.as_mut().ok_or(FAILED)?;
        if pending.receipt != receipt || pending.preview.is_some() {
            return Err(FAILED);
        }
        let ack = pending.ack.take().ok_or(FAILED)?;
        ack.try_send(()).map_err(|_| FAILED)
    }

    fn clear(&mut self, receipt: u32) {
        if self.pending.as_ref().is_some_and(|p| p.receipt == receipt) {
            self.pending = None;
        }
    }
}

#[derive(Default)]
pub(crate) struct PreviewSlot(Mutex<Slot>);

struct Cleanup {
    app: AppHandle,
    receipt: u32,
    hidden: Option<WebviewWindow>,
}

impl Drop for Cleanup {
    fn drop(&mut self) {
        if let Ok(mut slot) = self.app.state::<PreviewSlot>().0.lock() {
            slot.clear(self.receipt);
        }
        if let Some(hidden) = self.hidden.take() {
            // Only the newly created target. Never close a previously open Code workspace.
            let _ = hidden.destroy();
        }
    }
}

fn target(window: &WebviewWindow) -> bool {
    if window.label() != CODE
        || tauri::is_dev()
        || !window
            .url()
            .is_ok_and(|url| bundled_or_development_origin(&url, false))
    {
        return false;
    }
    let Some(current) = window.app_handle().get_webview_window(CODE) else {
        return false;
    };
    // The supplied window is determined by Tauri injection, not by an IPC argument.
    window
        .hwnd()
        .ok()
        .is_some_and(|hwnd| current.hwnd().ok() == Some(hwnd))
}

fn consent(owner: isize, name: &str) -> Result<bool, &'static str> {
    let hwnd = HWND(owner as *mut _);
    let owner = Some(hwnd);
    if !unsafe { IsWindow(owner) }.as_bool() {
        return Err(DIALOG);
    }
    if !still_foreground(hwnd) {
        return Err(BACKGROUND);
    }
    // Name is capped and cannot contain controls, path separators, or bidi overrides.
    let message: Vec<u16> = format!(
        "Move this read-only local preview to a new Code window?\n\n{name}\n\nThe file itself and your account will not be moved."
    )
    .encode_utf16()
    .chain([0])
    .collect();
    let result = unsafe {
        MessageBoxW(
            owner,
            PCWSTR(message.as_ptr()),
            w!("Genyxo Desktop · Move local preview"),
            MB_OKCANCEL | MB_DEFBUTTON2 | MB_ICONQUESTION | MB_SETFOREGROUND,
        )
    };
    match result {
        IDOK if unsafe { IsWindow(owner) }.as_bool() => Ok(true),
        IDCANCEL => Ok(false),
        _ => Err(DIALOG),
    }
}

#[tauri::command]
pub(crate) async fn desktop_menu_move_preview(
    window: WebviewWindow,
    preview: Preview,
) -> Result<bool, &'static str> {
    if window.label() != "main" {
        return Err(SOURCE);
    }
    if !preview.valid() {
        return Err(INVALID);
    }
    let owner = trusted_owner(&window)?;
    let _lease = MenuLease::acquire()?;
    let app = window.app_handle();
    if app.get_webview_window(CODE).is_some() {
        return Err("Close the existing Code window before moving a preview");
    }
    let name = preview.name.clone();
    if !tauri::async_runtime::spawn_blocking(move || consent(owner, &name))
        .await
        .map_err(|_| DIALOG)??
    {
        return Ok(false);
    }
    let (receipt, receiver) = app
        .state::<PreviewSlot>()
        .0
        .lock()
        .map_err(|_| FAILED)?
        .stage(preview)?;
    let mut cleanup = Cleanup {
        app: app.clone(),
        receipt,
        hidden: None,
    };
    let hidden = create_code(app)?;
    cleanup.hidden = Some(hidden.clone());
    tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(DEADLINE))
        .await
        .map_err(|_| FAILED)?
        .map_err(|_| TIMEOUT)?;
    // The receiver has committed the preview and explicitly acknowledged the exact receipt.
    if !app
        .get_webview_window("main")
        .and_then(|main| main.hwnd().ok())
        .is_some_and(|hwnd| hwnd.0 as isize == owner)
    {
        return Err(FAILED);
    }
    focus(&hidden)?;
    cleanup.hidden = None;
    Ok(true)
}

#[tauri::command]
pub(crate) async fn desktop_menu_receive_preview(
    window: WebviewWindow,
    slot: State<'_, PreviewSlot>,
) -> Result<Option<ReceivedPreview>, &'static str> {
    if !target(&window) {
        return Err(FAILED);
    }
    Ok(slot.0.lock().map_err(|_| FAILED)?.receive())
}

#[tauri::command]
pub(crate) async fn desktop_menu_confirm_preview(
    window: WebviewWindow,
    slot: State<'_, PreviewSlot>,
    receipt: u32,
) -> Result<(), &'static str> {
    if !target(&window) {
        return Err(FAILED);
    }
    slot.0.lock().map_err(|_| FAILED)?.confirm(receipt)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str, text: &str) -> Preview {
        Preview {
            view: PreviewView::File,
            name: name.into(),
            text: text.into(),
            shortened: false,
        }
    }

    #[test]
    fn preview_names_and_unicode_bounds_are_fail_closed() {
        for name in [
            "",
            "..",
            "C:\\a.txt",
            "folder/a.txt",
            "file\nbad",
            "a\u{202e}b",
        ] {
            assert!(!file(name, "hello").valid());
        }
        assert!(file("пример.txt", "read-only\r\n\t\u{1f680}").valid());
        assert!(!file("a.txt", "nul\0").valid());
        assert!(file("a.txt", &"あ".repeat(MAX_TEXT_UNITS)).valid());
        assert!(!file("a.txt", &"あ".repeat(MAX_TEXT_UNITS + 1)).valid());
        assert!(!file("a.txt", &"\u{1f680}".repeat(MAX_TEXT_UNITS / 2 + 1)).valid());
        let mut html = file("a.HTM", "<p>Пример</p>");
        html.view = PreviewView::Html;
        assert!(html.valid());
        html.name = "a.svg".into();
        assert!(!html.valid());
    }

    #[test]
    fn handoff_is_single_use_exact_receipt_and_loses_no_source_on_timeout() {
        let mut slot = Slot::default();
        assert!(slot.receive().is_none());
        let (receipt, ack) = slot.stage(file("a.txt", "source preview")).unwrap();
        assert!(slot.stage(file("b.txt", "cannot overwrite")).is_err());
        assert!(slot.confirm(receipt).is_err());
        let target = slot.receive().unwrap();
        assert_eq!(target.receipt, receipt);
        assert_eq!(target.preview.text, "source preview");
        assert!(slot.receive().is_none());
        assert!(slot.confirm(receipt + 1).is_err());
        assert!(ack.try_recv().is_err());
        assert!(slot.confirm(receipt).is_ok());
        assert!(slot.confirm(receipt).is_err());
        assert!(ack.try_recv().is_ok());
        slot.clear(receipt);
        let (next, ack) = slot.stage(file("c.txt", "expire unclaimed")).unwrap();
        assert_ne!(receipt, next);
        slot.clear(receipt);
        assert!(slot.pending.is_some());
        drop(ack);
        slot.clear(next);
        assert!(slot.receive().is_none());
    }
}
