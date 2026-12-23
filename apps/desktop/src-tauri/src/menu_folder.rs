//! User-initiated native folder chooser. Only names (no paths or contents) cross IPC.
use crate::menu_window::{BACKGROUND, MenuLease, still_foreground, trusted_owner};
use serde::Serialize;
use std::{
    ffi::OsString,
    fs,
    os::windows::{ffi::OsStringExt, fs::MetadataExt},
    path::{Component, Path, PathBuf, Prefix},
};
use tauri::WebviewWindow;
use windows::{
    Win32::{
        Foundation::HWND,
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoTaskMemFree, CoUninitialize,
        },
        UI::Shell::{
            FOS_DONTADDTORECENT, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR, FOS_PATHMUSTEXIST,
            FOS_PICKFOLDERS, FileOpenDialog, IFileOpenDialog, SIGDN_FILESYSPATH,
        },
    },
    core::w,
};

#[derive(Serialize)]
pub(crate) struct FolderSummary {
    name: String,
    entries: Vec<String>,
    truncated: bool,
}
const LIMIT: usize = 128;
const SKIP: u32 = 0x2 | 0x4 | 0x400; // Hidden, system, reparse point.
const REPARSE: u32 = 0x400;

// The existing Windows crate is intentionally not given new feature/dependency groups.
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetDriveTypeW(root: *const u16) -> u32;
}

fn clean_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 1024
        && s != "."
        && s != ".."
        && !s.chars().any(|c| {
            c.is_control()
                || matches!(c, '/' | '\\' | ':' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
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
    path.ancestors().all(|ancestor| {
        fs::symlink_metadata(ancestor)
            .is_ok_and(|m| m.is_dir() && m.file_attributes() & REPARSE == 0)
    })
}
fn list_folder(path: &Path) -> Result<FolderSummary, &'static str> {
    if !local_path(path) {
        return Err("Choose a local folder on this device");
    }
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| clean_name(s))
        .ok_or("Folder name unavailable")?
        .to_string();
    let mut entries = Vec::new();
    let mut truncated = false;
    // Bound inspected entries, including special/hidden items, not just accepted names.
    for (index, item) in fs::read_dir(path)
        .map_err(|_| "Cannot read folder names")?
        .take(LIMIT + 1)
        .enumerate()
    {
        if index == LIMIT {
            truncated = true;
            break;
        }
        let item = item.map_err(|_| "Cannot read folder names")?;
        if !item
            .metadata()
            .is_ok_and(|m| m.file_attributes() & SKIP == 0 && (m.is_dir() || m.is_file()))
        {
            continue;
        }
        if let Some(s) = item.file_name().to_str().filter(|s| clean_name(s)) {
            entries.push(s.to_string());
        }
    }
    entries.sort();
    Ok(FolderSummary {
        name,
        entries,
        truncated,
    })
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}
fn choose(owner: isize) -> Result<Option<PathBuf>, &'static str> {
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
        dialog
            .SetOptions(
                flags
                    | FOS_PICKFOLDERS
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
    let owner = trusted_owner(window)?;
    let lease = MenuLease::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        std::thread::Builder::new()
            .name("genyxo-folder-picker".into())
            .spawn(move || choose(owner))
            .map_err(|_| "Folder chooser unavailable")?
            .join()
            .map_err(|_| "Folder chooser unavailable")?
    })
    .await
    .map_err(|_| "Folder chooser unavailable")?
}

#[tauri::command]
pub(crate) async fn desktop_menu_pick_folder(
    window: WebviewWindow,
) -> Result<Option<FolderSummary>, &'static str> {
    match pick(&window).await? {
        Some(selected) => tauri::async_runtime::spawn_blocking(move || list_folder(&selected))
            .await
            .map_err(|_| "Folder chooser unavailable")?
            .map(Some),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filters_display_names_and_untrusted_roots() {
        for bad in ["", "..", "./a", "a\\b", "C:x", "a\nb", "a\u{202e}b"] {
            assert!(!clean_name(bad));
        }
        assert!(clean_name("Проект 2026.md"));
        for bad in [r"relative", r"\\server\share\dir", r"\\?\C:\x", r"C:\"] {
            assert!(!local_path(Path::new(bad)));
        }
    }
    #[test]
    fn explicit_folder_summary_is_shallow_and_bounded() {
        let dir = std::env::temp_dir().join(format!(
            "genyxo-folder-summary-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        let inner = dir.join("nested");
        fs::create_dir(&inner).unwrap();
        fs::write(inner.join("not-listed"), b"").unwrap();
        fs::write(dir.join("local.txt"), b"not read").unwrap();
        let result = list_folder(&dir).unwrap();
        assert_eq!(result.entries, ["local.txt", "nested"]);
        assert!(!result.truncated);
        for i in 0..LIMIT {
            fs::write(dir.join(format!("item-{i}")), b"").unwrap();
        }
        let result = list_folder(&dir).unwrap();
        assert_eq!(result.entries.len(), LIMIT);
        assert!(result.truncated);
        for i in 0..LIMIT {
            fs::remove_file(dir.join(format!("item-{i}"))).unwrap();
        }
        fs::remove_file(inner.join("not-listed")).unwrap();
        fs::remove_dir(inner).unwrap();
        fs::remove_file(dir.join("local.txt")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
