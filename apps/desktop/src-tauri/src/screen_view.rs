//! One picture of a window or a screen the person has just chosen. Nothing runs in the background,
//! nothing is written to disk and nothing leaves the computer from here: the page gets raw pixels.
use crate::{
    os::screen::{sources, take},
    pet_window::companion_window,
};
use serde::Serialize;
use tauri::{AppHandle, WebviewWindow, ipc::Response};

pub(crate) const REFUSED: &str = "screen-unavailable";
pub(crate) const PREVIEW: i32 = 320;
const PICTURE: i32 = 2_048;

#[derive(Serialize)]
pub(crate) struct Source {
    pub(crate) id: String,
    pub(crate) kind: &'static str,
    pub(crate) title: String,
    pub(crate) width: i32,
    pub(crate) height: i32,
}

pub(crate) fn fit(w: i32, h: i32, limit: i32) -> (i32, i32) {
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

#[tauri::command]
pub(crate) async fn desktop_screen_sources(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Vec<Source>, &'static str> {
    if !companion_window(&window) {
        return Err(REFUSED);
    }
    sources(&app).await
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
}
