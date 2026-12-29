use crate::{
    code_workspace::{Reply, SKIPPED, allowed, blocking, digest, secret},
    file_text::{passages, read, readable},
    menu_folder::{local_path, pick},
    os::files::{away, hidden},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::{Duration, Instant, UNIX_EPOCH},
};
use tauri::{Manager, State, WebviewWindow};

const STORE: &str = "file-index.sqlite3";
const MAX_FOLDERS: usize = 12;
const MAX_FILES: usize = 20_000;
const MAX_VISITED: usize = 300_000;
const PASSAGE: usize = 1_100;
const MAX_WORDS: usize = 16;
const MAX_ROWS: usize = 80;
const PER_FILE: usize = 3;
const REST: Duration = Duration::from_secs(120);
const COMMON: [&str; 44] = [
    "the",
    "and",
    "for",
    "with",
    "what",
    "where",
    "when",
    "how",
    "which",
    "that",
    "this",
    "from",
    "my",
    "is",
    "in",
    "of",
    "to",
    "что",
    "где",
    "как",
    "когда",
    "какой",
    "какая",
    "какие",
    "мой",
    "мои",
    "моя",
    "моих",
    "про",
    "для",
    "или",
    "это",
    "найди",
    "файл",
    "файлах",
    "на",
    "по",
    "що",
    "де",
    "як",
    "мої",
    "моїх",
    "знайди",
    "файлі",
];

#[derive(Default)]
struct Work {
    busy: AtomicBool,
    again: AtomicBool,
    done: AtomicUsize,
    total: AtomicUsize,
    last: Mutex<Option<Instant>>,
}

#[derive(Default)]
pub(crate) struct FileIndex(Arc<Work>);

#[derive(Serialize)]
pub(crate) struct Folder {
    id: String,
    name: String,
    path: String,
    files: u32,
    unread: u32,
    missing: bool,
}

#[derive(Serialize)]
pub(crate) struct Overview {
    folders: Vec<Folder>,
    busy: bool,
    done: usize,
    total: usize,
}

#[derive(Debug, Serialize)]
pub(crate) struct Passage {
    page: u32,
    text: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct Hit {
    id: i64,
    name: String,
    place: String,
    passages: Vec<Passage>,
}

fn open(file: &Path) -> Reply<Connection> {
    let db = Connection::open(file).map_err(|_| "failed")?;
    prepare(&db).map_err(|_| "failed")?;
    Ok(db)
}

fn prepare(db: &Connection) -> rusqlite::Result<()> {
    db.busy_timeout(Duration::from_secs(5))?;
    db.execute_batch(
        "PRAGMA journal_mode = WAL;
        PRAGMA secure_delete = ON;
        CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, path TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS files (
            id INTEGER PRIMARY KEY, folder TEXT NOT NULL, path TEXT NOT NULL,
            size INTEGER NOT NULL, changed INTEGER NOT NULL, readable INTEGER NOT NULL,
            UNIQUE (folder, path));
        CREATE TABLE IF NOT EXISTS parts (
            id INTEGER PRIMARY KEY, file INTEGER NOT NULL, page INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS parts_file ON parts (file);
        CREATE VIRTUAL TABLE IF NOT EXISTS texts
            USING fts5 (name, body, tokenize = 'unicode61 remove_diacritics 2');",
    )
}

fn folders(db: &Connection) -> rusqlite::Result<Vec<(String, PathBuf)>> {
    db.prepare("SELECT id, path FROM folders ORDER BY rowid")?
        .query_map([], |row| {
            Ok((row.get(0)?, PathBuf::from(row.get::<_, String>(1)?)))
        })?
        .collect()
}

fn forget_file(db: &Connection, file: i64) -> rusqlite::Result<()> {
    db.execute(
        "DELETE FROM texts WHERE rowid IN (SELECT id FROM parts WHERE file = ?1)",
        [file],
    )?;
    db.execute("DELETE FROM parts WHERE file = ?1", [file])?;
    db.execute("DELETE FROM files WHERE id = ?1", [file])?;
    Ok(())
}

fn forget_folder(db: &mut Connection, folder: &str) -> rusqlite::Result<()> {
    let change = db.transaction()?;
    let files: Vec<i64> = change
        .prepare("SELECT id FROM files WHERE folder = ?1")?
        .query_map([folder], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    for file in files {
        forget_file(&change, file)?;
    }
    change.execute("DELETE FROM folders WHERE id = ?1", [folder])?;
    change.commit()
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Stamp {
    size: i64,
    changed: i64,
    away: bool,
}

fn walk(root: &Path) -> HashMap<String, Stamp> {
    let mut found = HashMap::new();
    let mut waiting = vec![root.to_path_buf()];
    let mut visited = 0;
    while let Some(folder) = waiting.pop() {
        let Ok(entries) = std::fs::read_dir(folder) else {
            continue;
        };
        for entry in entries.flatten() {
            visited += 1;
            if visited > MAX_VISITED || found.len() >= MAX_FILES {
                return found;
            }
            let Ok(meta) = entry.metadata() else { continue };
            let title = entry.file_name();
            let name = title.to_string_lossy();
            let cloud = away(&meta);
            if hidden(&title, &meta) && !cloud || name.starts_with(['.', '~']) {
                continue;
            }
            if meta.is_dir() {
                if !SKIPPED.contains(&&*name) {
                    waiting.push(entry.path());
                }
            } else if meta.is_file()
                && readable(&name)
                && !secret(&name)
                && let Ok(path) = entry.path().strip_prefix(root)
            {
                let changed = meta
                    .modified()
                    .ok()
                    .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                    .map_or(0, |time| time.as_millis() as i64);
                found.insert(
                    path.to_string_lossy().into_owned(),
                    Stamp {
                        size: meta.len() as i64,
                        changed,
                        away: cloud,
                    },
                );
            }
        }
    }
    found
}

fn title(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

fn add_file(
    db: &mut Connection,
    folder: &str,
    path: &str,
    stamp: Stamp,
    text: Option<&str>,
) -> rusqlite::Result<()> {
    let change = db.transaction()?;
    let known = change
        .query_row("SELECT 1 FROM folders WHERE id = ?1", [folder], |_| Ok(()))
        .optional()?;
    if known.is_none() {
        return Ok(());
    }
    let old: Option<i64> = change
        .query_row(
            "SELECT id FROM files WHERE folder = ?1 AND path = ?2",
            [folder, path],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(old) = old {
        forget_file(&change, old)?;
    }
    change.execute(
        "INSERT INTO files (folder, path, size, changed, readable) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![folder, path, stamp.size, stamp.changed, text.is_some()],
    )?;
    let file = change.last_insert_rowid();
    let mut parts = text.map(|text| passages(text, PASSAGE)).unwrap_or_default();
    if parts.is_empty() {
        parts.push((0, String::new()));
    }
    for (page, body) in parts {
        change.execute(
            "INSERT INTO parts (file, page) VALUES (?1, ?2)",
            params![file, page],
        )?;
        change.execute(
            "INSERT INTO texts (rowid, name, body) VALUES (?1, ?2, ?3)",
            params![change.last_insert_rowid(), title(path), body],
        )?;
    }
    change.commit()
}

fn scan(db: &mut Connection, work: &Work) -> rusqlite::Result<()> {
    let mut fresh = Vec::new();
    for (folder, root) in folders(db)? {
        if !root.is_dir() {
            continue;
        }
        let found = walk(&root);
        let known: Vec<(i64, String, i64, i64, bool)> = db
            .prepare("SELECT id, path, size, changed, readable FROM files WHERE folder = ?1")?
            .query_map([&folder], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            })?
            .collect::<rusqlite::Result<_>>()?;
        let mut same = HashSet::new();
        for (id, path, size, changed, _) in known {
            match found.get(&path) {
                Some(stamp) if stamp.size == size && stamp.changed == changed => {
                    same.insert(path);
                }
                Some(_) => {}
                None => forget_file(db, id)?,
            }
        }
        fresh.extend(
            found
                .into_iter()
                .filter(|(path, _)| !same.contains(path))
                .map(|(path, stamp)| (folder.clone(), root.clone(), path, stamp)),
        );
    }
    fresh.sort_by_key(|(.., stamp)| std::cmp::Reverse(stamp.changed));
    work.done.store(0, Ordering::Release);
    work.total.store(fresh.len(), Ordering::Release);
    for (folder, root, path, stamp) in fresh {
        if work.again.load(Ordering::Acquire) {
            break;
        }
        let text = (!stamp.away).then(|| read(&root.join(&path))).flatten();
        let kept = if stamp.away {
            Stamp {
                changed: -1,
                ..stamp
            }
        } else {
            stamp
        };
        add_file(db, &folder, &path, kept, text.as_deref())?;
        work.done.fetch_add(1, Ordering::AcqRel);
    }
    Ok(())
}

fn stems(query: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for word in query
        .split(|symbol: char| !symbol.is_alphanumeric())
        .map(str::to_lowercase)
    {
        let length = word.chars().count();
        if length < 2 || COMMON.contains(&word.as_str()) {
            continue;
        }
        let keep = match length {
            _ if word.chars().any(|symbol| symbol.is_ascii_digit()) => length,
            0..=4 => length,
            5 => 4,
            6..=8 => length - 2,
            _ => length - 3,
        };
        let stem: String = word.chars().take(keep).collect();
        if !found.contains(&stem) {
            found.push(stem);
        }
        if found.len() == MAX_WORDS {
            break;
        }
    }
    found
}

fn find(db: &Connection, query: &str, limit: usize) -> rusqlite::Result<Vec<Hit>> {
    let stems = stems(query);
    if stems.is_empty() {
        return Ok(Vec::new());
    }
    let wanted = stems
        .iter()
        .map(|stem| format!("\"{stem}\"*"))
        .collect::<Vec<_>>()
        .join(" OR ");
    let mut statement = db.prepare(
        "SELECT files.id, files.path, folders.path, parts.page, texts.body
        FROM texts JOIN parts ON parts.id = texts.rowid
        JOIN files ON files.id = parts.file JOIN folders ON folders.id = files.folder
        WHERE texts MATCH ?1 ORDER BY bm25(texts, 4.0, 1.0) LIMIT ?2",
    )?;
    let rows = statement.query_map(params![wanted, MAX_ROWS as i64], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, u32>(3)?,
            row.get::<_, String>(4)?,
        ))
    })?;
    let mut hits: Vec<(HashSet<usize>, Hit)> = Vec::new();
    for row in rows {
        let (id, path, root, page, body) = row?;
        let name = title(&path).to_owned();
        let whole = format!("{name} {body}").to_lowercase();
        let starts: HashSet<usize> = whole
            .split(|symbol: char| !symbol.is_alphanumeric())
            .flat_map(|word| {
                stems
                    .iter()
                    .enumerate()
                    .filter(move |(_, stem)| word.starts_with(stem.as_str()))
                    .map(|(index, _)| index)
            })
            .collect();
        let at = match hits.iter().position(|(_, hit)| hit.id == id) {
            Some(at) => at,
            None => {
                let place = Path::new(&root)
                    .join(&path)
                    .parent()
                    .map(|folder| folder.to_string_lossy().into_owned())
                    .unwrap_or_default();
                hits.push((
                    HashSet::new(),
                    Hit {
                        id,
                        name,
                        place,
                        passages: Vec::new(),
                    },
                ));
                hits.len() - 1
            }
        };
        let (words, hit) = &mut hits[at];
        words.extend(starts);
        if hit.passages.len() < PER_FILE && !body.is_empty() {
            hit.passages.push(Passage { page, text: body });
        }
    }
    let needed = stems.len().min(2);
    hits.retain(|(words, _)| words.len() >= needed);
    hits.sort_by_key(|(words, _)| std::cmp::Reverse(words.len()));
    Ok(hits.into_iter().take(limit).map(|(_, hit)| hit).collect())
}

fn store(window: &WebviewWindow) -> Reply<PathBuf> {
    let dir = window.path().app_local_data_dir().map_err(|_| "failed")?;
    std::fs::create_dir_all(&dir).map_err(|_| "failed")?;
    Ok(dir.join(STORE))
}

fn refresh(work: &Arc<Work>, file: PathBuf, now: bool) {
    if !now
        && work
            .last
            .lock()
            .is_ok_and(|last| last.is_some_and(|last| last.elapsed() < REST))
    {
        return;
    }
    if work.busy.swap(true, Ordering::AcqRel) {
        work.again.fetch_or(now, Ordering::AcqRel);
        return;
    }
    let work = work.clone();
    let _ = std::thread::Builder::new()
        .name("genyxo-files".into())
        .spawn(move || {
            loop {
                work.again.store(false, Ordering::Release);
                if let Ok(mut db) = open(&file) {
                    let _ = scan(&mut db, &work);
                }
                if !work.again.load(Ordering::Acquire) {
                    break;
                }
            }
            if let Ok(mut last) = work.last.lock() {
                *last = Some(Instant::now());
            }
            work.total.store(0, Ordering::Release);
            work.busy.store(false, Ordering::Release);
        });
}

fn overview(db: &Connection, work: &Work) -> rusqlite::Result<Overview> {
    let folders = folders(db)?
        .into_iter()
        .map(|(id, path)| {
            let (files, unread) = db.query_row(
                "SELECT COUNT(*), COALESCE(SUM(1 - readable), 0) FROM files WHERE folder = ?1",
                [&id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            Ok(Folder {
                id,
                name: path
                    .file_name()
                    .map_or_else(|| path.to_string_lossy(), |name| name.to_string_lossy())
                    .into_owned(),
                missing: !path.is_dir(),
                path: path.to_string_lossy().into_owned(),
                files,
                unread,
            })
        })
        .collect::<rusqlite::Result<_>>()?;
    Ok(Overview {
        folders,
        busy: work.busy.load(Ordering::Acquire),
        done: work.done.load(Ordering::Acquire),
        total: work.total.load(Ordering::Acquire),
    })
}

fn add_folder(db: &mut Connection, root: &Path) -> Reply<()> {
    let known = folders(db).map_err(|_| "failed")?;
    if known.iter().any(|(_, path)| root.starts_with(path)) {
        return Ok(());
    }
    let inside: Vec<_> = known
        .iter()
        .filter(|(_, path)| path.starts_with(root))
        .map(|(id, _)| id)
        .collect();
    if known.len() - inside.len() >= MAX_FOLDERS {
        return Err("full");
    }
    for id in inside {
        forget_folder(db, id).map_err(|_| "failed")?;
    }
    let path = root.to_string_lossy();
    db.execute(
        "INSERT INTO folders (id, path) VALUES (?1, ?2)",
        [digest(path.as_bytes()).as_str(), &path],
    )
    .map(|_| ())
    .map_err(|_| "failed")
}

#[tauri::command]
pub(crate) async fn desktop_files_state(
    window: WebviewWindow,
    index: State<'_, FileIndex>,
) -> Reply<Overview> {
    allowed(&window)?;
    let (file, work) = (store(&window)?, index.0.clone());
    blocking(move || overview(&open(&file)?, &work).map_err(|_| "failed")).await
}

#[tauri::command]
pub(crate) async fn desktop_files_add(
    window: WebviewWindow,
    index: State<'_, FileIndex>,
) -> Reply<Option<Overview>> {
    allowed(&window)?;
    let Some(root) = pick(&window).await? else {
        return Ok(None);
    };
    if !local_path(&root) {
        return Err("denied");
    }
    let (file, work) = (store(&window)?, index.0.clone());
    blocking(move || {
        let mut db = open(&file)?;
        add_folder(&mut db, &root)?;
        refresh(&work, file, true);
        overview(&db, &work).map(Some).map_err(|_| "failed")
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_files_remove(
    window: WebviewWindow,
    index: State<'_, FileIndex>,
    folder: String,
) -> Reply<Overview> {
    allowed(&window)?;
    let (file, work) = (store(&window)?, index.0.clone());
    blocking(move || {
        let mut db = open(&file)?;
        forget_folder(&mut db, &folder).map_err(|_| "failed")?;
        if folders(&db).is_ok_and(|left| left.is_empty()) {
            let _ = db.execute_batch("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
        }
        overview(&db, &work).map_err(|_| "failed")
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_files_refresh(
    window: WebviewWindow,
    index: State<'_, FileIndex>,
    now: bool,
) -> Reply<()> {
    allowed(&window)?;
    refresh(&index.0, store(&window)?, now);
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_files_find(
    window: WebviewWindow,
    query: String,
    limit: usize,
) -> Reply<Vec<Hit>> {
    allowed(&window)?;
    let file = store(&window)?;
    let query: String = query.chars().take(2_000).collect();
    blocking(move || find(&open(&file)?, &query, limit.min(20)).map_err(|_| "failed")).await
}

#[tauri::command]
pub(crate) async fn desktop_files_open(window: WebviewWindow, id: i64) -> Reply<()> {
    allowed(&window)?;
    let file = store(&window)?;
    blocking(move || {
        let (root, path): (String, String) = open(&file)?
            .query_row(
                "SELECT folders.path, files.path FROM files
                JOIN folders ON folders.id = files.folder WHERE files.id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(|_| "missing")?;
        let whole = Path::new(&root).join(&path);
        if !readable(&path) || !whole.is_file() {
            return Err("missing");
        }
        crate::official_web::open_system_browser(&whole.to_string_lossy()).map_err(|_| "failed")
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(hits: &[Hit]) -> Vec<&str> {
        hits.iter().map(|hit| hit.name.as_str()).collect()
    }

    #[test]
    fn folders_are_read_searched_and_forgotten() {
        let dir = crate::os::files::scratch().join(format!("genyxo-index-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Дом")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules")).unwrap();
        let put = |name: &str, text: &str| std::fs::write(dir.join(name), text).unwrap();
        put(
            "Дом/Договор аренды.txt",
            "Арендатор Иван платит 500 евро каждый месяц.",
        );
        put("notes.md", "Buy milk. Call Ivan about the car.");
        put("node_modules/readme.md", "Договор аренды Иван");
        put("credentials.json", "Договор аренды Иван");
        std::fs::write(
            dir.join("rent.pdf"),
            crate::file_text::sample_pdf("Monthly rent payment"),
        )
        .unwrap();
        let mut db = Connection::open_in_memory().unwrap();
        prepare(&db).unwrap();
        let work = Work::default();
        add_folder(&mut db, &dir).unwrap();
        add_folder(&mut db, &dir.join("Дом")).unwrap();
        scan(&mut db, &work).unwrap();
        let seen = overview(&db, &work).unwrap();
        assert_eq!((seen.folders.len(), seen.folders[0].files), (1, 3));
        let hits = find(&db, "Сколько Иван платит по договору аренды?", 6).unwrap();
        assert_eq!(names(&hits), ["Договор аренды.txt"]);
        assert!(hits[0].place.ends_with("Дом"));
        assert!(hits[0].passages[0].text.contains("500 евро"));
        let hits = find(&db, "monthly rent", 6).unwrap();
        assert_eq!(names(&hits), ["rent.pdf"]);
        assert!(find(&db, "\" OR * NEAR(", 6).unwrap().is_empty());
        put("notes.md", "Sell the bicycle tomorrow, please.");
        std::fs::remove_file(dir.join("rent.pdf")).unwrap();
        scan(&mut db, &work).unwrap();
        assert!(find(&db, "monthly rent", 6).unwrap().is_empty());
        assert!(find(&db, "buy milk", 6).unwrap().is_empty());
        assert_eq!(
            names(&find(&db, "bicycle tomorrow", 6).unwrap()),
            ["notes.md"]
        );
        let folder = folders(&db).unwrap()[0].0.clone();
        forget_folder(&mut db, &folder).unwrap();
        let left: i64 = db
            .query_row("SELECT COUNT(*) FROM texts", [], |row| row.get(0))
            .unwrap();
        assert_eq!(left, 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
