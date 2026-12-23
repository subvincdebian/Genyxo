//! Only two known local windows and fixed operations. No command accepts paths, URLs or shell text.
use crate::bundled_or_development_origin;
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, webview::NewWindowResponse};
use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::GetForegroundWindow};

pub(crate) const CODE: &str = "code-window";
static MENU_BUSY: AtomicBool = AtomicBool::new(false);

pub(crate) struct MenuLease;
impl MenuLease {
    pub(crate) fn acquire() -> Result<Self, &'static str> {
        MENU_BUSY
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Relaxed)
            .map(|_| Self)
            .map_err(|_| "A desktop action is already open")
    }
}
impl Drop for MenuLease {
    fn drop(&mut self) {
        MENU_BUSY.store(false, Ordering::Release);
    }
}
pub(crate) const BACKGROUND: &str = "desktop-menu-background";

fn owns_foreground(owner: HWND, foreground: HWND) -> bool {
    !owner.0.is_null() && owner == foreground
}

pub(crate) fn still_foreground(owner: HWND) -> bool {
    owns_foreground(owner, unsafe { GetForegroundWindow() })
}

pub(crate) fn trusted_owner(window: &WebviewWindow) -> Result<isize, &'static str> {
    if !matches!(window.label(), "main" | CODE)
        || tauri::is_dev()
        || !window
            .url()
            .is_ok_and(|url| bundled_or_development_origin(&url, false))
    {
        return Err("desktop-menu-untrusted");
    }
    let hwnd = window.hwnd().map_err(|_| "desktop-menu-untrusted")?;
    // The OS foreground top-level window is authoritative. Tao's cached focus can lag a
    // WebView2 file picker or a browser child-control focus transition in the same window.
    if !still_foreground(hwnd) {
        return Err(BACKGROUND);
    }
    Ok(hwnd.0 as isize)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_current_exact_non_null_native_window_is_foreground() {
        let main = HWND(std::ptr::without_provenance_mut(10));
        let other = HWND(std::ptr::without_provenance_mut(20));
        assert!(owns_foreground(main, main));
        assert!(!owns_foreground(main, other));
        assert!(!owns_foreground(main, HWND::default()));
        assert!(!owns_foreground(HWND::default(), HWND::default()));
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum WindowAction {
    NewCodeWindow,
    MainWindow,
    FullScreen,
    CloseWindow,
    Exit,
}

pub(crate) fn focus(window: &WebviewWindow) -> Result<(), &'static str> {
    window
        .show()
        .and_then(|_| window.unminimize())
        .and_then(|_| window.set_focus())
        .map_err(|_| "Window could not be focused")
}

pub(crate) fn create_code(app: &tauri::AppHandle) -> Result<WebviewWindow, &'static str> {
    WebviewWindowBuilder::new(app, CODE, WebviewUrl::App("index.html".into()))
        .title("Genyxo Desktop")
        .inner_size(1024.0, 704.0)
        .min_inner_size(480.0, 360.0)
        .center()
        .enable_clipboard_access()
        .disable_drag_drop_handler()
        .visible(false)
        .on_navigation(|url| bundled_or_development_origin(url, false))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .map_err(|_| "Code window could not open")
}

// WebView2 window creation can deadlock in a synchronous Windows command.
#[tauri::command]
pub(crate) async fn desktop_menu_window(
    window: WebviewWindow,
    action: WindowAction,
) -> Result<(), &'static str> {
    trusted_owner(&window)?;
    let _lease = MenuLease::acquire()?;
    let app = window.app_handle();
    match action {
        WindowAction::MainWindow => match app.get_webview_window("main") {
            Some(main) => focus(&main),
            None => crate::open_main(app)
                .map(|_| ())
                .map_err(|_| "Main window unavailable"),
        },
        WindowAction::FullScreen => window
            .is_fullscreen()
            .and_then(|value| window.set_fullscreen(!value))
            .map_err(|_| "Fullscreen unavailable"),
        WindowAction::CloseWindow => window.close().map_err(|_| "Window could not close"),
        WindowAction::Exit => {
            app.exit(0);
            Ok(())
        }
        WindowAction::NewCodeWindow => {
            if let Some(existing) = app.get_webview_window(CODE) {
                return focus(&existing);
            }
            if window.label() != "main" {
                return Err("Unavailable in this window");
            }
            let code = create_code(app)?;
            focus(&code)
        }
    }
}
