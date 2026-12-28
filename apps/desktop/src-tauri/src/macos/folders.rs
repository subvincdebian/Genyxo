use super::{dialogs, files::linked};
use crate::menu_window::{MenuLease, trusted_owner};
use std::{
    ffi::CString,
    fs,
    mem::MaybeUninit,
    os::unix::ffi::OsStrExt,
    path::{Component, Path, PathBuf},
};
use tauri::WebviewWindow;

const UNAVAILABLE: &str = "Folder chooser unavailable";

fn on_this_mac(path: &Path) -> bool {
    let Ok(path) = CString::new(path.as_os_str().as_bytes()) else {
        return false;
    };
    let mut found = MaybeUninit::<libc::statfs>::uninit();
    unsafe {
        libc::statfs(path.as_ptr(), found.as_mut_ptr()) == 0
            && found.assume_init().f_flags & libc::MNT_LOCAL as u32 != 0
    }
}

pub(crate) fn local_path(path: &Path) -> bool {
    let mut parts = path.components();
    matches!(parts.next(), Some(Component::RootDir))
        && path.file_name().is_some()
        && parts.all(|part| matches!(part, Component::Normal(_)))
        && path
            .ancestors()
            .all(|part| fs::symlink_metadata(part).is_ok_and(|m| m.is_dir() && !linked(&m)))
        && on_this_mac(path)
}

async fn run(
    window: &WebviewWindow,
    work: impl FnOnce(&WebviewWindow) -> Option<PathBuf> + Send + 'static,
) -> Result<Option<PathBuf>, &'static str> {
    trusted_owner(window)?;
    let lease = MenuLease::acquire()?;
    let window = window.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        work(&window)
    })
    .await
    .map_err(|_| UNAVAILABLE)
}

pub(crate) async fn pick(window: &WebviewWindow) -> Result<Option<PathBuf>, &'static str> {
    run(window, |window| dialogs::choose(window, true)).await
}

#[cfg(product)]
pub(crate) async fn pick_file(window: &WebviewWindow) -> Result<Option<PathBuf>, &'static str> {
    run(window, |window| dialogs::choose(window, false)).await
}

#[cfg(product)]
pub(crate) async fn pick_save(
    window: &WebviewWindow,
    name: &str,
) -> Result<Option<PathBuf>, &'static str> {
    let kind = |path: &Path| path.extension().map(|part| part.to_ascii_lowercase());
    let wanted = kind(Path::new(name));
    let name = name.to_owned();
    match run(window, move |window| dialogs::choose_target(window, &name)).await? {
        Some(path) if kind(&path) != wanted => Err(UNAVAILABLE),
        found => Ok(found),
    }
}
