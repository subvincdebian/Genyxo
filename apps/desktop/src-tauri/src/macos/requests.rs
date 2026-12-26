use super::dialogs::ask;
use tauri::WebviewWindow;

pub(crate) async fn confirm_preview(
    window: &WebviewWindow,
    _: isize,
    name: &str,
) -> Result<bool, &'static str> {
    let window = window.clone();
    let text = format!(
        "Move this read-only local preview to a new Code window?\n\n{name}\n\nThe file itself and your account will not be moved."
    );
    tauri::async_runtime::spawn_blocking(move || ask(&window, &text, false))
        .await
        .map_err(|_| "Move preview: confirmation unavailable")
}
