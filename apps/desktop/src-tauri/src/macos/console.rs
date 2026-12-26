use super::dialogs::ask;
use std::process::Command;
use tauri::WebviewWindow;

const UNAVAILABLE: &str = "Terminal unavailable";

pub(crate) fn process_is_elevated() -> Result<bool, &'static str> {
    Ok(unsafe { libc::geteuid() } == 0)
}

pub(crate) async fn open_terminal(window: &WebviewWindow, _: isize) -> Result<bool, &'static str> {
    if process_is_elevated()? {
        return Err("Open Genyxo Desktop without administrator privileges to use Command Prompt");
    }
    let window = window.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !ask(
            &window,
            "Open a separate Terminal window?\n\nOnly you can type commands in this window. Genyxo does not send commands or read their output.",
            false,
        ) {
            return Ok(false);
        }
        Command::new("/usr/bin/open")
            .args(["-a", "Terminal"])
            .status()
            .ok()
            .filter(|status| status.success())
            .map(|_| true)
            .ok_or(UNAVAILABLE)
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}
