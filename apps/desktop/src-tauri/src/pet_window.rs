//! A see-through window for the desktop pet. Clicks pass through it everywhere except the
//! rectangles the pet page reports, and it holds a shorter command list than the main window.
use crate::{
    bundled_or_development_origin, menu_window,
    os::pointer::{cover, inside_window, pressed},
    packaged_origin, packaged_workspace_window,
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
    AppHandle, Emitter, EventTarget, Manager, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent, webview::NewWindowResponse,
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
    through: Arc<AtomicBool>,
}

pub(crate) struct Through(Arc<AtomicBool>);
impl Drop for Through {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}
impl Pet {
    pub(crate) fn see_through(&self, window: &WebviewWindow) -> Through {
        self.through.store(true, Ordering::Release);
        let _ = window.set_ignore_cursor_events(true);
        Through(self.through.clone())
    }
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

fn clicked_away(open: bool, inside: bool, down: bool, was_down: bool) -> bool {
    open && !inside && down && !was_down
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
            let Some((x, y)) = inside_window(&window) else {
                continue;
            };
            let (inside, holding) = pet.zones.lock().map_or((false, false), |zones| {
                (covers(&zones.list, x, y), zones.holding)
            });
            let open = pet.open.load(Ordering::Acquire);
            let down = open && pressed();
            if clicked_away(open, inside || holding, down, was_down) {
                let _ = window.emit_to(EventTarget::webview_window(PET), AWAY, ());
            }
            was_down = down;
            let through = pet.through.load(Ordering::Acquire);
            let pass = through || !(inside || holding);
            if through {
                passing = true;
            }
            if pass != passing && window.set_ignore_cursor_events(pass).is_ok() {
                passing = pass;
            }
            if holding || round.is_multiple_of(CHECK_AREA) {
                cover(&window, holding);
            }
        }
        pet.watching.store(false, Ordering::Release);
    });
}

fn create(app: &AppHandle) -> Option<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, PET, WebviewUrl::App("index.html".into()))
        .title("Genyxo pet")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(cfg!(target_os = "macos"))
        .accept_first_mouse(true)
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
    cover(&window, false);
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
