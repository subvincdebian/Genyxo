use crate::quick_window::near;
use objc2_core_graphics::{CGEvent, CGEventSource, CGEventSourceStateID, CGMouseButton};
use tauri::{LogicalPosition, LogicalSize, Manager, Monitor, WebviewWindow};

pub(crate) fn cursor() -> Option<(f64, f64)> {
    let point = CGEvent::location(Some(&*CGEvent::new(None)?));
    Some((point.x, point.y))
}

pub(crate) fn right() -> bool {
    CGEventSource::button_state(
        CGEventSourceStateID::CombinedSessionState,
        CGMouseButton::Right,
    )
}

pub(crate) fn here() -> Option<(f64, f64)> {
    cursor()
}

pub(crate) fn pressed() -> bool {
    [
        CGMouseButton::Left,
        CGMouseButton::Right,
        CGMouseButton::Center,
    ]
    .into_iter()
    .any(|button| CGEventSource::button_state(CGEventSourceStateID::CombinedSessionState, button))
}

pub(crate) fn inside_window(window: &WebviewWindow) -> Option<(f64, f64)> {
    let scale = window.scale_factor().ok()?;
    let origin = window.outer_position().ok()?.to_logical::<f64>(scale);
    let (x, y) = cursor()?;
    Some((x - origin.x, y - origin.y))
}

pub(crate) fn work_area(monitor: &Monitor) -> (LogicalPosition<f64>, LogicalSize<f64>) {
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    (area.position.to_logical(scale), area.size.to_logical(scale))
}

pub(crate) fn monitor_under_cursor(window: &WebviewWindow) -> Option<Monitor> {
    let (x, y) = cursor()?;
    window
        .app_handle()
        .available_monitors()
        .ok()?
        .into_iter()
        .find(|monitor| {
            let scale = monitor.scale_factor();
            let start = monitor.position().to_logical::<f64>(scale);
            let size = monitor.size().to_logical::<f64>(scale);
            x >= start.x && y >= start.y && x < start.x + size.width && y < start.y + size.height
        })
}

pub(crate) fn beside(window: &WebviewWindow, size: (f64, f64)) -> bool {
    let place = || {
        let at = cursor()?;
        let (start, room) = work_area(&monitor_under_cursor(window)?);
        let (spot, above) = near(at, [start.x, start.y, room.width, room.height], size);
        window.set_size(LogicalSize::new(size.0, size.1)).ok()?;
        window
            .set_position(LogicalPosition::new(spot.0, spot.1))
            .ok()?;
        Some(above)
    };
    place().unwrap_or(false)
}

pub(crate) fn cover(window: &WebviewWindow, by_pointer: bool) {
    let monitor = if by_pointer {
        monitor_under_cursor(window)
    } else {
        window.current_monitor().ok().flatten()
    };
    if let Some(monitor) = monitor {
        cover_near(window, &monitor);
    }
}

pub(crate) fn cover_near(window: &WebviewWindow, monitor: &Monitor) {
    let Ok(scale) = window.scale_factor() else {
        return;
    };
    let (position, size) = work_area(monitor);
    let near = |a: f64, b: f64| (a - b).abs() < 1.0;
    if !window.outer_position().is_ok_and(|now| {
        let now = now.to_logical::<f64>(scale);
        near(now.x, position.x) && near(now.y, position.y)
    }) {
        let _ = window.set_position(position);
    }
    if !window.inner_size().is_ok_and(|now| {
        let now = now.to_logical::<f64>(scale);
        near(now.width, size.width) && near(now.height, size.height)
    }) {
        let _ = window.set_size(size);
    }
}
