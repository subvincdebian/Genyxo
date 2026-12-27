use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};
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

pub(crate) fn pressed() -> bool {
    [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
        .iter()
        .any(|key| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0)
}

fn cursor() -> Option<POINT> {
    let mut cursor = POINT::default();
    unsafe { GetCursorPos(&mut cursor) }.ok()?;
    Some(cursor)
}

pub(crate) fn inside_window(window: &WebviewWindow) -> Option<(f64, f64)> {
    let (scale, origin) = (window.scale_factor().ok()?, window.outer_position().ok()?);
    let cursor = cursor()?;
    Some((
        f64::from(cursor.x - origin.x) / scale,
        f64::from(cursor.y - origin.y) / scale,
    ))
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

pub(crate) fn cover(window: &WebviewWindow, by_pointer: bool) {
    let monitor = if by_pointer {
        let Some(cursor) = cursor() else {
            return;
        };
        unsafe { MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST) }
    } else {
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        unsafe { MonitorFromWindow(HWND(hwnd.0), MONITOR_DEFAULTTONEAREST) }
    };
    fill(window, monitor);
}

pub(crate) fn cover_near(window: &WebviewWindow, other: HWND) {
    fill(window, unsafe {
        MonitorFromWindow(other, MONITOR_DEFAULTTONEAREST)
    });
}

fn fill(window: &WebviewWindow, monitor: HMONITOR) {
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
