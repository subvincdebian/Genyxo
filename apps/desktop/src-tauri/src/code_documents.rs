use crate::code_workspace::{
    CodeState, MAX_ENTRIES, REPARSE, Reply, SKIPPED, allowed, blocking, resolve_file, secret,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use std::{
    fs,
    os::windows::fs::MetadataExt,
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{State, WebviewWindow};

const MAX_DOCUMENT: u64 = 1_400_000;
const MAX_FOUND: usize = 20;
const MAX_VISITED: usize = 20_000;
const DOCUMENTS: [&str; 16] = [
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "epub", "csv",
    "tsv", "txt", "md",
];

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct Found {
    path: String,
    size: u64,
    changed: u64,
}

fn document(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| DOCUMENTS.contains(&value.to_ascii_lowercase().as_str()))
        && !secret(name)
}

fn changed(root: &Path, since: SystemTime) -> Vec<Found> {
    let mut found = Vec::new();
    let mut pending = vec![(root.to_path_buf(), String::new())];
    let mut visited = 0;
    while let Some((directory, prefix)) = pending.pop() {
        let Ok(items) = fs::read_dir(&directory) else {
            continue;
        };
        for item in items.take(MAX_ENTRIES).flatten() {
            visited += 1;
            if visited > MAX_VISITED {
                return found;
            }
            let (Ok(meta), Some(name)) = (
                item.metadata(),
                item.file_name().to_str().map(str::to_owned),
            ) else {
                continue;
            };
            if meta.file_attributes() & REPARSE != 0 {
                continue;
            }
            let path = format!("{prefix}{name}");
            if meta.is_dir() {
                if !SKIPPED.contains(&name.as_str()) && !name.starts_with('.') {
                    pending.push((item.path(), format!("{path}/")));
                }
                continue;
            }
            let Ok(at) = meta.modified() else { continue };
            if !document(&name) || at < since || meta.len() == 0 {
                continue;
            }
            found.push(Found {
                path,
                size: meta.len(),
                changed: at
                    .duration_since(UNIX_EPOCH)
                    .map_or(0, |value| value.as_millis() as u64),
            });
            if found.len() >= MAX_FOUND {
                return found;
            }
        }
    }
    found
}

fn load(root: &Path, path: &str) -> Reply<String> {
    if !document(path) {
        return Err("denied");
    }
    let file = resolve_file(root, path)?;
    let meta = fs::metadata(&file).map_err(|_| "missing")?;
    if !meta.is_file() {
        return Err("missing");
    }
    if meta.len() > MAX_DOCUMENT {
        return Err("large");
    }
    fs::read(&file)
        .map(|raw| STANDARD.encode(raw))
        .map_err(|_| "failed")
}

#[tauri::command]
pub(crate) async fn desktop_code_documents(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    since: u64,
) -> Reply<Vec<Found>> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    if !project.local() {
        return Ok(Vec::new());
    }
    blocking(move || {
        Ok(changed(
            &project.root,
            UNIX_EPOCH + Duration::from_millis(since.min(u64::from(u32::MAX) * 1_000)),
        ))
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_code_document(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
) -> Reply<String> {
    allowed(&window)?;
    let project = code.trusted_local(&project)?;
    blocking(move || load(&project.root, &path)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_fresh_documents_are_found_and_read() {
        let root = std::env::temp_dir().join(format!("genyxo-documents-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for folder in ["out", "node_modules/pkg", ".hidden"] {
            fs::create_dir_all(root.join(folder)).unwrap();
        }
        for file in [
            "out/Report.PDF",
            "out/main.ts",
            "node_modules/pkg/notes.md",
            ".hidden/plan.md",
        ] {
            fs::write(root.join(file), "body").unwrap();
        }
        let hour = Duration::from_secs(3_600);
        let paths = |since| {
            changed(&root, since)
                .into_iter()
                .map(|item| item.path)
                .collect::<Vec<_>>()
        };
        assert_eq!(paths(SystemTime::now() - hour), ["out/Report.PDF"]);
        assert!(paths(SystemTime::now() + hour).is_empty());
        assert_eq!(load(&root, "out/Report.PDF").unwrap(), "Ym9keQ==");
        assert_eq!(load(&root, "out/main.ts"), Err("denied"));
        assert!(load(&root, "../outside.pdf").is_err());
        fs::write(root.join("big.pdf"), vec![1; MAX_DOCUMENT as usize + 1]).unwrap();
        assert_eq!(load(&root, "big.pdf"), Err("large"));
        fs::remove_dir_all(&root).unwrap();
    }
}
