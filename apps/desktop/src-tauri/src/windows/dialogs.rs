use crate::{
    code_workspace::{Reply, blocking},
    menu_window::trusted_owner,
};
use tauri::{WebviewWindow, Window};
use windows::{
    Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            IDOK, MB_DEFBUTTON2, MB_ICONQUESTION, MB_ICONWARNING, MB_OKCANCEL, MB_SETFOREGROUND,
            MESSAGEBOX_STYLE, MessageBoxW,
        },
    },
    core::{PCWSTR, w},
};

fn ask(owner: isize, text: &str, icon: MESSAGEBOX_STYLE) -> bool {
    let text: Vec<u16> = text.encode_utf16().chain([0]).collect();
    let answer = unsafe {
        MessageBoxW(
            Some(HWND(owner as *mut _)),
            PCWSTR(text.as_ptr()),
            w!("Genyxo Desktop"),
            MB_OKCANCEL | MB_DEFBUTTON2 | icon | MB_SETFOREGROUND,
        )
    };
    answer == IDOK
}

pub(crate) async fn consent(window: &WebviewWindow, text: &str, warning: bool) -> Reply<bool> {
    let owner = trusted_owner(window)?;
    let text = text.to_owned();
    blocking(move || {
        Ok(ask(
            owner,
            &text,
            if warning {
                MB_ICONWARNING
            } else {
                MB_ICONQUESTION
            },
        ))
    })
    .await
}

pub(crate) fn warn(window: &Window, text: &str) -> bool {
    let owner = window.hwnd().map(|owner| owner.0 as isize).unwrap_or(0);
    ask(owner, text, MB_ICONWARNING)
}
