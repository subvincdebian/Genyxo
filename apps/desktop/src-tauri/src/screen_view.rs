//! One picture of a window or a screen the person has just chosen. Nothing runs in the background,
//! nothing is written to disk and nothing leaves the computer from here: the page gets raw pixels.
use crate::pet_window::{PET, companion_window};
use serde::Serialize;
use std::{ffi::c_void, time::Duration};
use tauri::{AppHandle, Manager, WebviewWindow, ipc::Response};
use windows::{
    Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::{
            Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmFlush, DwmGetWindowAttribute},
            Gdi::{
                BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CAPTUREBLT, CreateCompatibleBitmap,
                CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, EnumDisplayMonitors,
                GetDC, GetDIBits, HALFTONE, HBITMAP, HDC, HGDIOBJ, HMONITOR, ReleaseDC, SRCCOPY,
                SelectObject, SetStretchBltMode, StretchBlt,
            },
        },
        Storage::Xps::{PRINT_WINDOW_FLAGS, PrintWindow},
        UI::WindowsAndMessaging::{
            EnumWindows, GW_OWNER, GWL_EXSTYLE, GetWindow, GetWindowDisplayAffinity,
            GetWindowLongPtrW, GetWindowRect, GetWindowTextW, IsIconic, IsWindowVisible,
            SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE, WS_EX_APPWINDOW,
            WS_EX_TOOLWINDOW,
        },
    },
    core::BOOL,
};

const REFUSED: &str = "screen-unavailable";
const FULL_CONTENT: PRINT_WINDOW_FLAGS = PRINT_WINDOW_FLAGS(2);
const MAX_SOURCES: usize = 40;
const PREVIEW: i32 = 320;
const PICTURE: i32 = 2_048;
const SETTLE: Duration = Duration::from_millis(60);

#[derive(Serialize)]
pub(crate) struct Source {
    id: String,
    kind: &'static str,
    title: String,
    width: i32,
    height: i32,
}

#[derive(Clone, Copy)]
struct Area {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

impl From<RECT> for Area {
    fn from(r: RECT) -> Self {
        Self {
            x: r.left,
            y: r.top,
            w: r.right - r.left,
            h: r.bottom - r.top,
        }
    }
}

struct Shown {
    hwnd: isize,
    title: String,
    whole: Area,
    seen: Area,
}

fn attribute<T: Default>(hwnd: HWND, name: windows::Win32::Graphics::Dwm::DWMWINDOWATTRIBUTE) -> T {
    let mut value = T::default();
    let _ = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            name,
            (&raw mut value).cast::<c_void>(),
            size_of::<T>() as u32,
        )
    };
    value
}

fn describe(hwnd: HWND) -> Option<Shown> {
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return None;
        }
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        let owned = GetWindow(hwnd, GW_OWNER).is_ok_and(|owner| !owner.is_invalid());
        if style & WS_EX_TOOLWINDOW.0 != 0 || (owned && style & WS_EX_APPWINDOW.0 == 0) {
            return None;
        }
        let mut affinity = 0;
        if GetWindowDisplayAffinity(hwnd, &mut affinity).is_ok() && affinity != WDA_NONE.0 {
            return None;
        }
        if attribute::<u32>(hwnd, DWMWA_CLOAKED) != 0 {
            return None;
        }
        let mut text = [0_u16; 200];
        let length = usize::try_from(GetWindowTextW(hwnd, &mut text)).ok()?;
        let title = String::from_utf16_lossy(&text[..length]);
        let title: String = title.chars().filter(|c| !c.is_control()).collect();
        if title.trim().is_empty() || title == "Program Manager" {
            return None;
        }
        let mut whole = RECT::default();
        GetWindowRect(hwnd, &mut whole).ok()?;
        let whole = Area::from(whole);
        let frame = Area::from(attribute::<RECT>(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS));
        let seen = if frame.w > 0 && frame.h > 0 {
            frame
        } else {
            whole
        };
        (seen.w >= 80 && seen.h >= 60).then(|| Shown {
            hwnd: hwnd.0 as isize,
            title: title.trim().to_owned(),
            whole,
            seen,
        })
    }
}

unsafe extern "system" fn add_window(hwnd: HWND, list: LPARAM) -> BOOL {
    let list = unsafe { &mut *(list.0 as *mut Vec<Shown>) };
    if let Some(found) = describe(hwnd) {
        list.push(found);
    }
    BOOL::from(list.len() < MAX_SOURCES)
}

unsafe extern "system" fn add_screen(_: HMONITOR, _: HDC, area: *mut RECT, list: LPARAM) -> BOOL {
    let list = unsafe { &mut *(list.0 as *mut Vec<Area>) };
    list.push(Area::from(unsafe { *area }));
    BOOL::from(true)
}

fn windows_now(own: &[isize]) -> Vec<Shown> {
    let mut list: Vec<Shown> = Vec::new();
    let _ = unsafe { EnumWindows(Some(add_window), LPARAM(&raw mut list as isize)) };
    list.retain(|item| !own.contains(&item.hwnd));
    list
}

fn screens_now() -> Vec<Area> {
    let mut list: Vec<Area> = Vec::new();
    let _ = unsafe {
        EnumDisplayMonitors(None, None, Some(add_screen), LPARAM(&raw mut list as isize))
    };
    list.sort_by_key(|area| (area.x != 0 || area.y != 0, area.x, area.y));
    list
}

fn pet_handle(app: &AppHandle) -> Option<isize> {
    app.get_webview_window(PET)?
        .hwnd()
        .ok()
        .map(|hwnd| hwnd.0 as isize)
}

fn fit(w: i32, h: i32, limit: i32) -> (i32, i32) {
    let longest = w.max(h);
    if longest <= limit {
        return (w, h);
    }
    let scale = |side: i32| {
        i32::try_from(i64::from(side) * i64::from(limit) / i64::from(longest))
            .unwrap_or(1)
            .max(1)
    };
    (scale(w), scale(h))
}

struct Canvas {
    dc: HDC,
    bitmap: HBITMAP,
    before: HGDIOBJ,
}

impl Canvas {
    fn new(screen: HDC, w: i32, h: i32) -> Option<Self> {
        unsafe {
            let dc = CreateCompatibleDC(Some(screen));
            if dc.is_invalid() {
                return None;
            }
            let bitmap = CreateCompatibleBitmap(screen, w, h);
            if bitmap.is_invalid() {
                let _ = DeleteDC(dc);
                return None;
            }
            let before = SelectObject(dc, bitmap.into());
            Some(Self { dc, bitmap, before })
        }
    }
}

impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe {
            SelectObject(self.dc, self.before);
            let _ = DeleteObject(self.bitmap.into());
            let _ = DeleteDC(self.dc);
        }
    }
}

struct Desktop(HDC);
impl Drop for Desktop {
    fn drop(&mut self) {
        unsafe { ReleaseDC(None, self.0) };
    }
}

fn picture(
    limit: i32,
    area: Area,
    crop: (i32, i32, i32, i32),
    window: Option<HWND>,
) -> Option<Vec<u8>> {
    let (left, top, w, h) = crop;
    if !(1..=16_384).contains(&area.w) || !(1..=16_384).contains(&area.h) || w < 1 || h < 1 {
        return None;
    }
    let screen = Desktop(unsafe { GetDC(None) });
    let full = Canvas::new(screen.0, area.w, area.h)?;
    let (out_w, out_h) = fit(w, h, limit);
    let small = Canvas::new(screen.0, out_w, out_h)?;
    let mut pixels = vec![0_u8; usize::try_from(out_w).ok()? * usize::try_from(out_h).ok()? * 4];
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: out_w,
            biHeight: -out_h,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    unsafe {
        match window {
            Some(hwnd) => PrintWindow(hwnd, full.dc, FULL_CONTENT).ok().ok()?,
            None => BitBlt(
                full.dc,
                0,
                0,
                area.w,
                area.h,
                Some(screen.0),
                area.x,
                area.y,
                SRCCOPY | CAPTUREBLT,
            )
            .ok()?,
        }
        SetStretchBltMode(small.dc, HALFTONE);
        StretchBlt(
            small.dc,
            0,
            0,
            out_w,
            out_h,
            Some(full.dc),
            left,
            top,
            w,
            h,
            SRCCOPY,
        )
        .ok()
        .ok()?;
        let lines = GetDIBits(
            small.dc,
            small.bitmap,
            0,
            out_h as u32,
            Some(pixels.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        );
        if lines != out_h {
            return None;
        }
    }
    for pixel in pixels.as_chunks_mut::<4>().0 {
        pixel.swap(0, 2);
        pixel[3] = 255;
    }
    let mut reply = Vec::with_capacity(pixels.len() + 8);
    reply.extend_from_slice(&(out_w as u32).to_le_bytes());
    reply.extend_from_slice(&(out_h as u32).to_le_bytes());
    reply.extend_from_slice(&pixels);
    Some(reply)
}

struct Aside(Option<isize>);
impl Aside {
    fn new(pet: Option<isize>) -> Self {
        let hidden = pet.filter(|pet| {
            unsafe { SetWindowDisplayAffinity(HWND(*pet as *mut c_void), WDA_EXCLUDEFROMCAPTURE) }
                .is_ok()
        });
        if hidden.is_some() {
            std::thread::sleep(SETTLE);
            let _ = unsafe { DwmFlush() };
        }
        Self(hidden)
    }
}
impl Drop for Aside {
    fn drop(&mut self) {
        if let Some(pet) = self.0 {
            let _ = unsafe { SetWindowDisplayAffinity(HWND(pet as *mut c_void), WDA_NONE) };
        }
    }
}

fn take(app: &AppHandle, id: &str, limit: i32) -> Option<Vec<u8>> {
    let pet = pet_handle(app);
    let (kind, number) = id.split_once(':')?;
    match kind {
        "screen" => {
            let area = *screens_now().get(number.parse::<usize>().ok()?)?;
            let _aside = Aside::new(pet);
            picture(limit, area, (0, 0, area.w, area.h), None)
        }
        "window" => {
            let wanted = number.parse::<isize>().ok()?;
            let own: Vec<isize> = pet.into_iter().collect();
            let found = windows_now(&own)
                .into_iter()
                .find(|item| item.hwnd == wanted)?;
            let (whole, seen) = (found.whole, found.seen);
            let left = (seen.x - whole.x).max(0);
            let top = (seen.y - whole.y).max(0);
            picture(
                limit,
                whole,
                (
                    left,
                    top,
                    seen.w.min(whole.w - left),
                    seen.h.min(whole.h - top),
                ),
                Some(HWND(wanted as *mut c_void)),
            )
        }
        _ => None,
    }
}

#[tauri::command]
pub(crate) async fn desktop_screen_sources(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Vec<Source>, &'static str> {
    if !companion_window(&window) {
        return Err(REFUSED);
    }
    let own: Vec<isize> = pet_handle(&app).into_iter().collect();
    let screens = screens_now()
        .into_iter()
        .enumerate()
        .map(|(index, area)| Source {
            id: format!("screen:{index}"),
            kind: "screen",
            title: (index + 1).to_string(),
            width: area.w,
            height: area.h,
        });
    let windows = windows_now(&own).into_iter().map(|item| Source {
        id: format!("window:{}", item.hwnd),
        kind: "window",
        title: item.title,
        width: item.seen.w,
        height: item.seen.h,
    });
    Ok(screens.chain(windows).collect())
}

#[tauri::command]
pub(crate) async fn desktop_screen_picture(
    app: AppHandle,
    window: WebviewWindow,
    id: String,
    preview: bool,
) -> Result<Response, &'static str> {
    if !companion_window(&window) {
        return Err(REFUSED);
    }
    let limit = if preview { PREVIEW } else { PICTURE };
    tauri::async_runtime::spawn_blocking(move || take(&app, &id, limit))
        .await
        .ok()
        .flatten()
        .map(Response::new)
        .ok_or(REFUSED)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pictures_keep_their_shape_and_never_exceed_the_limit() {
        assert_eq!(fit(1_920, 1_080, 2_048), (1_920, 1_080));
        assert_eq!(fit(3_840, 2_160, 2_048), (2_048, 1_152));
        assert_eq!(fit(100, 4_000, 320), (8, 320));
        assert_eq!(fit(1, 16_000, 320), (1, 320));
    }

    #[test]
    fn a_screen_picture_carries_its_size_and_opaque_pixels() {
        let Some(area) = screens_now().first().copied() else {
            return;
        };
        let Some(reply) = picture(PREVIEW, area, (0, 0, area.w, area.h), None) else {
            return;
        };
        let side = |at: usize| u32::from_le_bytes(reply[at..at + 4].try_into().unwrap()) as usize;
        assert_eq!(reply.len(), 8 + side(0) * side(4) * 4);
        assert!(
            reply[8..]
                .as_chunks::<4>()
                .0
                .iter()
                .all(|pixel| pixel[3] == 255)
        );
    }
}
