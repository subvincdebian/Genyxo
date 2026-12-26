//! A see-through window for the desktop pet. Clicks pass through it everywhere except the
//! rectangles the pet page reports, and it holds a shorter command list than the main window.
use crate::{
    bundled_or_development_origin, menu_window, packaged_origin, packaged_workspace_window,
    quick_window::QUICK,
};
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, Window, WindowEvent, webview::NewWindowResponse,
};
use windows::Win32::{
    Foundation::{HWND, POINT},
    Graphics::Gdi::{
        GetMonitorInfoW, HMONITOR, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromPoint,
        MonitorFromWindow,
    },
    UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON},
        WindowsAndMessaging::GetCursorPos,
    },
};

pub(crate) const PET: &str = "pet";
const REFUSED: &str = "pet-unavailable";
const AWAY: &str = "desktop:pet-away";
const TICK: Duration = Duration::from_millis(24);
const CHECK_AREA: u32 = 80;
const MAX_ZONES: usize = 24;

#[derive(Default)]
struct Zones {
    list: Vec<[f64; 4]>,
    holding: bool,
}

#[derive(Clone, Default)]
pub(crate) struct Pet {
    zones: Arc<Mutex<Zones>>,
    watching: Arc<AtomicBool>,
    open: Arc<AtomicBool>,
}

pub(crate) fn pet_page(window: &WebviewWindow) -> bool {
    window.label() == PET && packaged_origin(window)
}

pub(crate) fn companion_window(window: &WebviewWindow) -> bool {
    packaged_workspace_window(window) || pet_page(window)
}

fn covers(zones: &[[f64; 4]], x: f64, y: f64) -> bool {
    zones
        .iter()
        .any(|[left, top, w, h]| x >= *left && y >= *top && x < left + w && y < top + h)
}

fn pressed() -> bool {
    [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
        .iter()
        .any(|key| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0)
}

fn clicked_away(open: bool, inside: bool, down: bool, was_down: bool) -> bool {
    open && !inside && down && !was_down
}

fn work_area(monitor: HMONITOR) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>)> {
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    unsafe { GetMonitorInfoW(monitor, &mut info) }.ok().ok()?;
    let area = info.rcWork;
    Some((
        PhysicalPosition::new(area.left, area.top),
        PhysicalSize::new(
            u32::try_from(area.right - area.left).ok()?,
            u32::try_from(area.bottom - area.top).ok()?,
        ),
    ))
}

fn cover(window: &WebviewWindow, monitor: HMONITOR) {
    let Some((position, size)) = work_area(monitor) else {
        return;
    };
    if window.outer_position().ok() != Some(position) {
        let _ = window.set_position(position);
    }
    if window.inner_size().ok() != Some(size) {
        let _ = window.set_size(size);
    }
}

fn watch(app: &AppHandle, pet: &Pet) {
    if pet.watching.swap(true, Ordering::AcqRel) {
        return;
    }
    let (app, pet) = (app.clone(), pet.clone());
    std::thread::spawn(move || {
        let mut passing = true;
        let mut round = 0_u32;
        let mut was_down = false;
        while let Some(window) = app.get_webview_window(PET) {
            std::thread::sleep(TICK);
            round = round.wrapping_add(1);
            let (Ok(hwnd), Ok(scale), Ok(origin)) = (
                window.hwnd(),
                window.scale_factor(),
                window.outer_position(),
            ) else {
                continue;
            };
            let mut cursor = POINT::default();
            if unsafe { GetCursorPos(&mut cursor) }.is_err() {
                continue;
            }
            let (inside, holding) = pet.zones.lock().map_or((false, false), |zones| {
                (
                    covers(
                        &zones.list,
                        f64::from(cursor.x - origin.x) / scale,
                        f64::from(cursor.y - origin.y) / scale,
                    ),
                    zones.holding,
                )
            });
            let open = pet.open.load(Ordering::Acquire);
            let down = open && pressed();
            if clicked_away(open, inside || holding, down, was_down) {
                let _ = window.emit_to(EventTarget::webview_window(PET), AWAY, ());
            }
            was_down = down;
            let pass = !(inside || holding);
            if pass != passing && window.set_ignore_cursor_events(pass).is_ok() {
                passing = pass;
            }
            if holding || round.is_multiple_of(CHECK_AREA) {
                let monitor = unsafe {
                    if holding {
                        MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST)
                    } else {
                        MonitorFromWindow(HWND(hwnd.0), MONITOR_DEFAULTTONEAREST)
                    }
                };
                cover(&window, monitor);
            }
        }
        pet.watching.store(false, Ordering::Release);
    });
}

fn create(app: &AppHandle) -> Option<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, PET, WebviewUrl::App("index.html".into()))
        .title("Genyxo")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .enable_clipboard_access()
        .disable_drag_drop_handler()
        .on_navigation(|url| bundled_or_development_origin(url, false))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .ok()?;
    window.set_ignore_cursor_events(true).ok()?;
    let hwnd = window.hwnd().ok()?;
    cover(&window, unsafe {
        MonitorFromWindow(HWND(hwnd.0), MONITOR_DEFAULTTONEAREST)
    });
    window.show().ok()?;
    Some(window)
}

#[tauri::command]
pub(crate) async fn desktop_pet_show(
    app: AppHandle,
    window: WebviewWindow,
    pet: State<'_, Pet>,
    shown: bool,
) -> Result<(), &'static str> {
    if !companion_window(&window) {
        return Err(REFUSED);
    }
    let known = app.get_webview_window(PET);
    if !shown {
        return known.map_or(Ok(()), |pet| pet.destroy().map_err(|_| REFUSED));
    }
    if known.is_none() {
        if let Ok(mut zones) = pet.zones.lock() {
            *zones = Zones::default();
        }
        pet.open.store(false, Ordering::Release);
        create(&app).ok_or(REFUSED)?;
    }
    watch(&app, &pet);
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_pet_zones(
    window: WebviewWindow,
    pet: State<'_, Pet>,
    list: Vec<[f64; 4]>,
    holding: bool,
) -> Result<(), &'static str> {
    if !pet_page(&window)
        || list.len() > MAX_ZONES
        || list.iter().flatten().any(|value| !value.is_finite())
    {
        return Err(REFUSED);
    }
    *pet.zones.lock().map_err(|_| REFUSED)? = Zones { list, holding };
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_pet_typing(
    window: WebviewWindow,
    pet: State<'_, Pet>,
    typing: bool,
) -> Result<(), &'static str> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    pet.open.store(typing, Ordering::Release);
    window.set_focusable(typing).map_err(|_| REFUSED)?;
    if typing {
        window.set_focus().map_err(|_| REFUSED)?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_pet_home(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<(), &'static str> {
    if !pet_page(&window) {
        return Err(REFUSED);
    }
    match app.get_webview_window("main") {
        Some(main) => menu_window::focus(&main),
        None => crate::open_main(&app).map(|_| ()).map_err(|_| REFUSED),
    }
}

pub(crate) fn on_window_event(window: &Window, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Destroyed) || matches!(window.label(), PET | QUICK) {
        return;
    }
    let app = window.app_handle();
    let working = ["main", menu_window::CODE]
        .iter()
        .any(|label| *label != window.label() && app.get_webview_window(label).is_some());
    if !working {
        for label in [PET, QUICK] {
            if let Some(helper) = app.get_webview_window(label) {
                let _ = helper.destroy();
            }
        }
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_reported_rectangles_take_the_pointer() {
        let zones = [[10.0, 10.0, 100.0, 50.0], [300.0, 0.0, 20.0, 20.0]];
        assert!(covers(&zones, 10.0, 10.0));
        assert!(covers(&zones, 319.0, 19.0));
        assert!(!covers(&zones, 110.0, 20.0));
        assert!(!covers(&zones, 200.0, 20.0));
        assert!(!covers(&[], 10.0, 10.0));
    }

    #[test]
    fn only_a_new_press_outside_an_open_card_counts_as_a_click_away() {
        assert!(clicked_away(true, false, true, false));
        assert!(!clicked_away(true, false, true, true));
        assert!(!clicked_away(true, true, true, false));
        assert!(!clicked_away(false, false, true, false));
        assert!(!clicked_away(true, false, false, true));
    }
}
