use super::files::linked;
use crate::menu_window::{BACKGROUND, MenuLease, still_foreground, trusted_owner};
use std::{
    ffi::OsString,
    fs,
    os::windows::ffi::OsStringExt,
    path::{Component, Path, PathBuf, Prefix},
};
use tauri::WebviewWindow;
#[cfg(product)]
use windows::{
    Win32::UI::Shell::{
        Common::COMDLG_FILTERSPEC, FOS_OVERWRITEPROMPT, FOS_STRICTFILETYPES, FileSaveDialog,
        IFileSaveDialog,
    },
    core::PCWSTR,
};
use windows::{
    Win32::{
        Foundation::HWND,
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoTaskMemFree, CoUninitialize,
        },
        UI::Shell::{
            FOS_DONTADDTORECENT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR,
            FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, FileOpenDialog, IFileOpenDialog, SIGDN_FILESYSPATH,
        },
    },
    core::w,
};

// The existing Windows crate is intentionally not given new feature/dependency groups.
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetDriveTypeW(root: *const u16) -> u32;
}

pub(crate) fn local_path(path: &Path) -> bool {
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return false;
    };
    let Prefix::Disk(letter) = prefix.kind() else {
        return false;
    };
    if !letter.is_ascii_alphabetic()
        || !matches!(parts.next(), Some(Component::RootDir))
        || path.file_name().is_none()
        || !parts.all(|part| matches!(part, Component::Normal(_)))
    {
        return false;
    }
    let root = [u16::from(letter), b':' as u16, b'\\' as u16, 0];
    // DRIVE_REMOVABLE or DRIVE_FIXED: never enumerate mapped shares, UNC, or devices.
    if !matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3) {
        return false;
    }
    path.ancestors()
        .all(|ancestor| fs::symlink_metadata(ancestor).is_ok_and(|m| m.is_dir() && !linked(&m)))
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}
#[cfg(product)]
fn choose_target(owner: isize, name: &str) -> Result<Option<PathBuf>, &'static str> {
    let owner = HWND(owner as *mut _);
    if !still_foreground(owner) {
        return Err(BACKGROUND);
    }
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|_| "Folder chooser unavailable")?
    };
    let _apartment = Apartment;
    let extension = Path::new(name)
        .extension()
        .and_then(|part| part.to_str())
        .ok_or("Folder chooser unavailable")?;
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (title, kind) = (wide(name), wide(extension));
    let filter = wide(&format!("*.{extension}"));
    unsafe {
        let open = || -> windows::core::Result<PathBuf> {
            let dialog: IFileSaveDialog =
                CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
            let flags = dialog.GetOptions()?;
            dialog.SetOptions(
                flags
                    | FOS_FORCEFILESYSTEM
                    | FOS_OVERWRITEPROMPT
                    | FOS_STRICTFILETYPES
                    | FOS_DONTADDTORECENT
                    | FOS_NOCHANGEDIR,
            )?;
            dialog.SetFileTypes(&[COMDLG_FILTERSPEC {
                pszName: PCWSTR(filter.as_ptr()),
                pszSpec: PCWSTR(filter.as_ptr()),
            }])?;
            dialog.SetDefaultExtension(PCWSTR(kind.as_ptr()))?;
            dialog.SetFileName(PCWSTR(title.as_ptr()))?;
            dialog.Show(Some(owner))?;
            let display = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let selected = PathBuf::from(OsString::from_wide(display.as_wide()));
            CoTaskMemFree(Some(display.0.cast()));
            Ok(selected)
        };
        match open() {
            Ok(path)
                if path
                    .extension()
                    .is_some_and(|found| found.eq_ignore_ascii_case(extension)) =>
            {
                Ok(Some(path))
            }
            Err(error) if error.code().0 as u32 == 0x800704c7 => Ok(None),
            _ => Err("Folder chooser unavailable"),
        }
    }
}
fn choose(owner: isize, folder: bool) -> Result<Option<PathBuf>, &'static str> {
    let owner = HWND(owner as *mut _);
    if !still_foreground(owner) {
        return Err(BACKGROUND);
    }
    // The short-lived chooser thread owns a fresh STA. No caller-provided HWND/path.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|_| "Folder chooser unavailable")?
    };
    let _apartment = Apartment;
    let selected: PathBuf = unsafe {
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
            .map_err(|_| "Folder chooser unavailable")?;
        let flags = dialog
            .GetOptions()
            .map_err(|_| "Folder chooser unavailable")?;
        let kind = if folder {
            FOS_PICKFOLDERS
        } else {
            FOS_FILEMUSTEXIST
        };
        dialog
            .SetOptions(
                flags
                    | kind
                    | FOS_FORCEFILESYSTEM
                    | FOS_PATHMUSTEXIST
                    | FOS_DONTADDTORECENT
                    | FOS_NOCHANGEDIR,
            )
            .map_err(|_| "Folder chooser unavailable")?;
        dialog
            .SetTitle(w!("Genyxo Desktop"))
            .map_err(|_| "Folder chooser unavailable")?;
        match dialog.Show(Some(owner)) {
            Ok(()) => (),
            Err(e) if e.code().0 as u32 == 0x800704c7 => return Ok(None), // User cancelled.
            Err(_) => return Err("Folder chooser unavailable"),
        }
        let item = dialog.GetResult().map_err(|_| "No selected folder")?;
        let display = item
            .GetDisplayName(SIGDN_FILESYSPATH)
            .map_err(|_| "Folder path unavailable")?;
        let selected = OsString::from_wide(display.as_wide());
        CoTaskMemFree(Some(display.0.cast()));
        PathBuf::from(selected)
    };
    Ok(Some(selected))
}

pub(crate) async fn pick(window: &WebviewWindow) -> Result<Option<PathBuf>, &'static str> {
    open(window, true).await
}

#[cfg(product)]
pub(crate) async fn pick_file(window: &WebviewWindow) -> Result<Option<PathBuf>, &'static str> {
    open(window, false).await
}

#[cfg(product)]
pub(crate) async fn pick_save(
    window: &WebviewWindow,
    name: &str,
) -> Result<Option<PathBuf>, &'static str> {
    let name = name.to_owned();
    run(window, move |owner| choose_target(owner, &name)).await
}

async fn open(window: &WebviewWindow, folder: bool) -> Result<Option<PathBuf>, &'static str> {
    run(window, move |owner| choose(owner, folder)).await
}

async fn run(
    window: &WebviewWindow,
    work: impl FnOnce(isize) -> Result<Option<PathBuf>, &'static str> + Send + 'static,
) -> Result<Option<PathBuf>, &'static str> {
    let owner = trusted_owner(window)?;
    let lease = MenuLease::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        std::thread::Builder::new()
            .name("genyxo-folder-picker".into())
            .spawn(move || work(owner))
            .map_err(|_| "Folder chooser unavailable")?
            .join()
            .map_err(|_| "Folder chooser unavailable")?
    })
    .await
    .map_err(|_| "Folder chooser unavailable")?
}
