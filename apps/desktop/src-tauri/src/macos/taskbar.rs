use tauri::WebviewWindow;

pub(crate) fn name(_: &str) {}

pub(crate) fn mark(window: &WebviewWindow, unread: bool) {
    let _ = window.set_badge_label(unread.then(|| "•".to_owned()));
}

pub(crate) fn tasks(_: [(&'static str, String); 3]) {}
