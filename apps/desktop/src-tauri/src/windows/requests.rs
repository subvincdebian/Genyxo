use crate::menu_window::{BACKGROUND, still_foreground};
use tauri::WebviewWindow;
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

const DIALOG: &str = "Move preview: confirmation unavailable";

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

pub(crate) async fn confirm_preview(
    _: &WebviewWindow,
    owner: isize,
    name: &str,
) -> Result<bool, &'static str> {
    let name = name.to_owned();
    tauri::async_runtime::spawn_blocking(move || consent(owner, &name))
        .await
        .map_err(|_| DIALOG)?
}
