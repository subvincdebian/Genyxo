//! Only two known local windows and fixed operations. No command accepts paths, URLs or shell text.
use crate::bundled_or_development_origin;
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    webview::NewWindowResponse,
};
#[cfg(windows)]
use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::GetForegroundWindow};

pub(crate) const CODE: &str = "code-window";
pub(crate) const OWN_FRAME: bool =
    cfg!(windows) && cfg!(not(feature = "native-account-lab")) && !tauri::is_dev();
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

#[cfg(windows)]
fn owns_foreground(owner: HWND, foreground: HWND) -> bool {
    !owner.0.is_null() && owner == foreground
}

#[cfg(windows)]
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
    let id = native_id(window).ok_or("desktop-menu-untrusted")?;
    // The OS foreground top-level window is authoritative. Tao's cached focus can lag a
    // WebView2 file picker or a browser child-control focus transition in the same window.
    #[cfg(windows)]
    let front = still_foreground(HWND(id as *mut _));
    #[cfg(not(windows))]
    let front = window.is_focused().unwrap_or(false);
    if !front {
        return Err(BACKGROUND);
    }
    Ok(id)
}

pub(crate) fn native_id(window: &WebviewWindow) -> Option<isize> {
    #[cfg(windows)]
    return window.hwnd().ok().map(|hwnd| hwnd.0 as isize);
    #[cfg(not(windows))]
    window.ns_window().ok().map(|pointer| pointer as isize)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_restored_window_stays_above_the_taskbar() {
        assert_eq!(inside(64, 1010, 0, 1020), 10);
        assert_eq!(inside(4, 1010, 0, 1020), 4);
        assert_eq!(inside(-30, 1010, 0, 1020), 0);
        assert_eq!(inside(50, 2000, 0, 1020), 0);
    }

    #[cfg(windows)]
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
    Minimize,
    ToggleMaximize,
    CloseWindow,
    Drag,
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
    let builder = WebviewWindowBuilder::new(app, CODE, WebviewUrl::App("index.html".into()));
    #[cfg(target_os = "macos")]
    let builder = crate::os::frame::native(builder);
    builder
        .title("Genyxo Desktop")
        .inner_size(1024.0, 704.0)
        .min_inner_size(480.0, 360.0)
        .center()
        .enable_clipboard_access()
        .disable_drag_drop_handler()
        .visible(false)
        .decorations(!OWN_FRAME)
        .on_navigation(|url| bundled_or_development_origin(url, false))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .map_err(|_| "Code window could not open")
}

fn trusted_window(window: &WebviewWindow) -> Result<(), &'static str> {
    if !matches!(window.label(), "main" | CODE)
        || !window
            .url()
            .is_ok_and(|url| bundled_or_development_origin(&url, tauri::is_dev()))
    {
        return Err("desktop-menu-untrusted");
    }
    Ok(())
}

fn inside(from: i32, size: u32, start: i32, room: u32) -> i32 {
    let last = start.saturating_add(room.saturating_sub(size) as i32);
    from.clamp(start, last)
}

fn keep_inside(window: &WebviewWindow) -> tauri::Result<()> {
    let Some(monitor) = window.current_monitor()? else {
        return Ok(());
    };
    let area = monitor.work_area();
    let (at, size) = (window.outer_position()?, window.outer_size()?);
    let next = PhysicalPosition::new(
        inside(at.x, size.width, area.position.x, area.size.width),
        inside(at.y, size.height, area.position.y, area.size.height),
    );
    if next == at {
        return Ok(());
    }
    window.set_position(next)
}

fn toggle_size(window: &WebviewWindow) -> tauri::Result<()> {
    if window.is_fullscreen()? {
        window.set_fullscreen(false)
    } else if window.is_maximized()? {
        window.unmaximize()?;
        keep_inside(window)
    } else {
        window.maximize()
    }
}

#[tauri::command]
pub(crate) fn desktop_window_state(window: WebviewWindow) -> Result<&'static str, &'static str> {
    trusted_window(&window)?;
    Ok(if window.is_fullscreen().unwrap_or(false) {
        "fullscreen"
    } else if window.is_maximized().unwrap_or(false) {
        "maximized"
    } else {
        "normal"
    })
}

// WebView2 window creation can deadlock in a synchronous Windows command.
#[tauri::command]
pub(crate) async fn desktop_menu_window(
    window: WebviewWindow,
    action: WindowAction,
) -> Result<(), &'static str> {
    trusted_window(&window)?;
    match action {
        WindowAction::Minimize => {
            return window
                .minimize()
                .map_err(|_| "Window could not be minimized");
        }
        WindowAction::ToggleMaximize => {
            return toggle_size(&window).map_err(|_| "Window could not resize");
        }
        WindowAction::Drag => {
            return window
                .start_dragging()
                .map_err(|_| "Window could not be moved");
        }
        WindowAction::CloseWindow => {
            return window.close().map_err(|_| "Window could not close");
        }
        _ => {}
    }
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
        WindowAction::Minimize
        | WindowAction::ToggleMaximize
        | WindowAction::CloseWindow
        | WindowAction::Drag => Ok(()),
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
