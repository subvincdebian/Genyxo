//! Manual console convenience. The renderer cannot send or receive shell I/O.
use crate::{
    menu_window::{MenuLease, trusted_owner},
    os::console::open_terminal,
};
use tauri::WebviewWindow;

#[cfg(product)]
pub(crate) use crate::os::console::process_is_elevated;

#[tauri::command]
pub(crate) async fn desktop_menu_open_terminal(
    window: WebviewWindow,
) -> Result<bool, &'static str> {
    let owner = trusted_owner(&window)?;
    let _lease = MenuLease::acquire()?;
    open_terminal(&window, owner).await
}
