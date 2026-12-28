//! User-initiated native folder chooser. Only names (no paths or contents) cross IPC.
use crate::os::files::hidden;
pub(crate) use crate::os::folders::{local_path, pick};
#[cfg(product)]
pub(crate) use crate::os::folders::{pick_file, pick_save};
use serde::Serialize;
use std::{fs, path::Path};
use tauri::WebviewWindow;

#[derive(Serialize)]
pub(crate) struct FolderSummary {
    name: String,
    entries: Vec<String>,
    truncated: bool,
}
const LIMIT: usize = 128;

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
            .is_ok_and(|m| !hidden(&item.file_name(), &m) && (m.is_dir() || m.is_file()))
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
        let dir = crate::os::files::scratch().join(format!(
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
