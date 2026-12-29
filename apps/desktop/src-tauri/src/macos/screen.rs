use crate::{
    pet_window::PET,
    screen_view::{Source, fit},
};
use block2::RcBlock;
use objc2::{AnyThread, rc::Retained};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGColorSpace, CGContext, CGImage, CGImageAlphaInfo,
    CGInterpolationQuality, CGPreflightScreenCaptureAccess, CGRequestScreenCaptureAccess,
};
use objc2_foundation::{NSArray, NSError};
use objc2_screen_capture_kit::{
    SCContentFilter, SCDisplay, SCScreenshotManager, SCShareableContent, SCStreamConfiguration,
    SCWindow,
};
use std::{sync::mpsc, time::Duration};
use tauri::{AppHandle, Manager};

const MAX_SOURCES: usize = 40;
const PATIENCE: Duration = Duration::from_secs(10);

pub(super) fn with_content<T: Send + 'static>(
    act: impl Fn(&SCShareableContent, mpsc::Sender<T>) + 'static,
) -> Option<T> {
    let (send, receive) = mpsc::channel();
    let ready = RcBlock::new(move |content: *mut SCShareableContent, _: *mut NSError| {
        if let Some(content) = unsafe { content.as_ref() } {
            act(content, send.clone());
        }
    });
    unsafe {
        SCShareableContent::getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler(
            true, true, &ready,
        );
    }
    drop(ready);
    receive.recv_timeout(PATIENCE).ok()
}

fn screens(content: &SCShareableContent) -> Vec<Retained<SCDisplay>> {
    let mut found = unsafe { content.displays() }.to_vec();
    found.sort_by_key(|screen| {
        let at = unsafe { screen.frame() }.origin;
        (at.x != 0.0 || at.y != 0.0, at.x as i64, at.y as i64)
    });
    found
}

fn title(window: &SCWindow) -> Option<String> {
    let frame = unsafe { window.frame() };
    if unsafe { window.windowLayer() != 0 || !window.isOnScreen() }
        || frame.size.width < 80.0
        || frame.size.height < 60.0
    {
        return None;
    }
    let owner = unsafe { window.owningApplication() }
        .map(|app| unsafe { app.applicationName() }.to_string())
        .unwrap_or_default();
    let own = unsafe { window.title() }.map(|title| title.to_string());
    let name = match own.filter(|title| !title.trim().is_empty()) {
        Some(title) if owner.is_empty() || title.contains(&owner) => title,
        Some(title) => format!("{title} · {owner}"),
        None => owner,
    };
    let name: String = name.chars().filter(|c| !c.is_control()).take(200).collect();
    (!name.trim().is_empty()).then(|| name.trim().to_owned())
}

fn list(content: &SCShareableContent) -> Vec<Source> {
    let mut found: Vec<Source> = screens(content)
        .iter()
        .enumerate()
        .map(|(index, screen)| Source {
            id: format!("screen:{index}"),
            kind: "screen",
            title: (index + 1).to_string(),
            width: unsafe { screen.width() } as i32,
            height: unsafe { screen.height() } as i32,
        })
        .collect();
    let windows = unsafe { content.windows() }.to_vec();
    found.extend(
        windows
            .iter()
            .filter_map(|window| {
                let size = unsafe { window.frame() }.size;
                Some(Source {
                    id: format!("window:{}", unsafe { window.windowID() }),
                    kind: "window",
                    title: title(window)?,
                    width: size.width as i32,
                    height: size.height as i32,
                })
            })
            .take(MAX_SOURCES),
    );
    found
}

fn pixels(image: &CGImage, limit: i32) -> Option<Vec<u8>> {
    let side = |value: usize| i32::try_from(value).ok().filter(|value| *value > 0);
    let (w, h) = fit(
        side(CGImage::width(Some(image)))?,
        side(CGImage::height(Some(image)))?,
        limit,
    );
    let (width, height) = (usize::try_from(w).ok()?, usize::try_from(h).ok()?);
    let mut reply = vec![0_u8; 8 + width * height * 4];
    reply[..4].copy_from_slice(&w.cast_unsigned().to_le_bytes());
    reply[4..8].copy_from_slice(&h.cast_unsigned().to_le_bytes());
    let space = CGColorSpace::new_device_rgb()?;
    let canvas = unsafe {
        CGBitmapContextCreate(
            reply[8..].as_mut_ptr().cast(),
            width,
            height,
            8,
            width * 4,
            Some(&space),
            CGImageAlphaInfo::NoneSkipLast.0,
        )
    }?;
    CGContext::set_interpolation_quality(Some(&canvas), CGInterpolationQuality::High);
    CGContext::draw_image(
        Some(&canvas),
        CGRect::new(
            CGPoint::new(0.0, 0.0),
            CGSize::new(f64::from(w), f64::from(h)),
        ),
        Some(image),
    );
    drop(canvas);
    for pixel in reply[8..].as_chunks_mut::<4>().0 {
        pixel[3] = 255;
    }
    Some(reply)
}

fn filter(
    content: &SCShareableContent,
    id: &str,
    pet: Option<u32>,
) -> Option<Retained<SCContentFilter>> {
    let (kind, number) = id.split_once(':')?;
    let windows = unsafe { content.windows() }.to_vec();
    match kind {
        "screen" => {
            let screens = screens(content);
            let screen = screens.get(number.parse::<usize>().ok()?)?;
            let hidden: Vec<_> = windows
                .into_iter()
                .filter(|window| Some(unsafe { window.windowID() }) == pet)
                .collect();
            Some(unsafe {
                SCContentFilter::initWithDisplay_excludingWindows(
                    SCContentFilter::alloc(),
                    screen,
                    &NSArray::from_retained_slice(&hidden),
                )
            })
        }
        "window" => {
            let wanted = number.parse::<u32>().ok()?;
            let window = windows.into_iter().find(|window| {
                let id = unsafe { window.windowID() };
                id == wanted && Some(id) != pet && title(window).is_some()
            })?;
            Some(unsafe {
                SCContentFilter::initWithDesktopIndependentWindow(SCContentFilter::alloc(), &window)
            })
        }
        _ => None,
    }
}

fn capture(
    content: &SCShareableContent,
    id: &str,
    pet: Option<u32>,
    limit: i32,
    send: mpsc::Sender<Option<Vec<u8>>>,
) {
    let Some(filter) = filter(content, id, pet) else {
        let _ = send.send(None);
        return;
    };
    unsafe {
        let area = filter.contentRect().size;
        let scale = f64::from(filter.pointPixelScale()).max(1.0);
        let (w, h) = fit(
            (area.width * scale) as i32,
            (area.height * scale) as i32,
            limit,
        );
        let settings = SCStreamConfiguration::new();
        settings.setWidth(usize::try_from(w.max(1)).unwrap_or(1));
        settings.setHeight(usize::try_from(h.max(1)).unwrap_or(1));
        settings.setShowsCursor(false);
        let done = RcBlock::new(move |image: *mut CGImage, _: *mut NSError| {
            let _ = send.send(image.as_ref().and_then(|image| pixels(image, limit)));
        });
        SCScreenshotManager::captureImageWithFilter_configuration_completionHandler(
            &filter,
            &settings,
            Some(&done),
        );
    }
}

fn pet_number(app: &AppHandle) -> Option<u32> {
    let window = app.get_webview_window(PET)?;
    let (send, receive) = mpsc::channel();
    app.run_on_main_thread(move || {
        let number = window.ns_window().ok().and_then(|pointer| {
            let window = unsafe { pointer.cast::<objc2_app_kit::NSWindow>().as_ref() }?;
            u32::try_from(window.windowNumber()).ok()
        });
        let _ = send.send(number);
    })
    .ok()?;
    receive.recv_timeout(Duration::from_secs(2)).ok().flatten()
}

pub(crate) fn take(app: &AppHandle, id: &str, limit: i32) -> Option<Vec<u8>> {
    if !CGPreflightScreenCaptureAccess() {
        return None;
    }
    let (id, pet) = (id.to_owned(), pet_number(app));
    with_content(move |content, send| capture(content, &id, pet, limit, send)).flatten()
}

pub(crate) async fn sources(_: &AppHandle) -> Result<Vec<Source>, &'static str> {
    if !CGPreflightScreenCaptureAccess() {
        CGRequestScreenCaptureAccess();
        return Err("screen-access");
    }
    tauri::async_runtime::spawn_blocking(|| {
        with_content(|content, send| {
            let _ = send.send(list(content));
        })
    })
    .await
    .ok()
    .flatten()
    .ok_or(crate::screen_view::REFUSED)
}
