use tauri::{AppHandle, Manager, Runtime, image::Image, include_image, tray::TrayIconId};
use windows::{
    Win32::{
        System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, REG_NOTIFY_CHANGE_LAST_SET, RRF_RT_REG_DWORD,
            RegCloseKey, RegGetValueW, RegNotifyChangeKeyValue, RegOpenKeyExW,
        },
        UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXICON, SM_CXSMICON, SYSTEM_METRICS_INDEX},
    },
    core::{PCWSTR, w},
};

static MARK: Image<'_> = include_image!("./icons/128x128@2x.png");
const THEME: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");

fn light_taskbar() -> bool {
    let mut value = 0_u32;
    let mut size = size_of::<u32>() as u32;
    unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            THEME,
            w!("SystemUsesLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some((&raw mut value).cast()),
            Some(&mut size),
        )
    }
    .is_ok()
        && value == 1
}

fn drawn(size: usize, light: bool) -> Image<'static> {
    let ink = if light { 0 } else { 255 };
    let (width, height) = (MARK.width() as usize, MARK.height() as usize);
    let source = MARK.rgba();
    let span = |at: usize, whole: usize| {
        let from = at * whole / size;
        from..((at + 1) * whole).div_ceil(size).max(from + 1)
    };
    let mut rgba = Vec::with_capacity(size * size * 4);
    for y in 0..size {
        for x in 0..size {
            let (mut sum, mut count) = (0_usize, 0_usize);
            for row in span(y, height) {
                for column in span(x, width) {
                    sum += usize::from(source[(row * width + column) * 4 + 3]);
                    count += 1;
                }
            }
            rgba.extend([ink, ink, ink, (sum / count) as u8]);
        }
    }
    Image::new_owned(rgba, size as u32, size as u32)
}

fn sized(metric: SYSTEM_METRICS_INDEX, usual: usize) -> Image<'static> {
    let size = usize::try_from(unsafe { GetSystemMetrics(metric) })
        .ok()
        .filter(|size| *size > 0)
        .unwrap_or(usual);
    drawn(size, light_taskbar())
}

pub(crate) fn window() -> Image<'static> {
    sized(SM_CXICON, 32)
}

pub(crate) fn tray() -> Image<'static> {
    sized(SM_CXSMICON, 16)
}

fn refresh<R: Runtime>(app: &AppHandle<R>, id: &TrayIconId) {
    let icon = window();
    for window in app.webview_windows().values() {
        let _ = window.set_icon(icon.clone());
    }
    if let Some(shown) = app.tray_by_id(id) {
        let _ = shown.set_icon(Some(tray()));
    }
}

pub(crate) fn follow_theme<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let app = app.clone();
    let id = TrayIconId::new(id);
    std::thread::spawn(move || {
        let mut key = HKEY::default();
        if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, THEME, None, KEY_NOTIFY, &mut key) }.is_err() {
            return;
        }
        let mut light = light_taskbar();
        while unsafe {
            RegNotifyChangeKeyValue(key, false, REG_NOTIFY_CHANGE_LAST_SET, None, false)
        }
        .is_ok()
        {
            let now = light_taskbar();
            if now == light {
                continue;
            }
            light = now;
            let (handle, id) = (app.clone(), id.clone());
            if app
                .run_on_main_thread(move || refresh(&handle, &id))
                .is_err()
            {
                break;
            }
        }
        let _ = unsafe { RegCloseKey(key) };
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_mark_is_white_on_dark_and_black_on_light_at_every_size() {
        for size in [16, 20, 24, 32, 40, 48, 64] {
            for (light, ink) in [(false, 255), (true, 0)] {
                let icon = drawn(size, light);
                assert_eq!((icon.width(), icon.height()), (size as u32, size as u32));
                let pixels = icon.rgba().as_chunks::<4>().0;
                assert!(pixels.iter().all(|p| p[..3] == [ink; 3]));
                assert_eq!(pixels[0][3], 0);
                let solid = pixels.iter().filter(|p| p[3] > 128).count();
                assert!((size * size / 5..size * size * 4 / 5).contains(&solid));
            }
        }
    }
}
