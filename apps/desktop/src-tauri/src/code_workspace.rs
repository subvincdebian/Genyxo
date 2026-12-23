use crate::{
    menu_folder::{local_path, pick},
    menu_terminal::process_is_elevated,
    menu_window::trusted_owner,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    env, fs,
    io::Read,
    os::windows::{fs::MetadataExt, process::CommandExt},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex, mpsc},
    time::{Duration, Instant},
};
use tauri::{Manager, State, WebviewWindow};
use windows::{
    Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            IDOK, MB_DEFBUTTON2, MB_ICONQUESTION, MB_OKCANCEL, MB_SETFOREGROUND, MessageBoxW,
        },
    },
    core::{PCWSTR, w},
};

const STORE: &str = "code-projects.json";
const MAX_PROJECTS: usize = 12;
const MAX_ENTRIES: usize = 2_000;
const MAX_READ: u64 = 512 * 1024;
const MAX_WRITE: usize = 1024 * 1024;
const MAX_SEARCH_FILE: u64 = 512 * 1024;
const MAX_SCANNED: usize = 20_000;
const MAX_MATCHES: usize = 100;
const MAX_CHANGES: usize = 500;
const MAX_OUTPUT: usize = 64 * 1024;
const MAX_DIFF: usize = 512 * 1024;
const MAX_COMMAND: usize = 2_000;
const GIT_LIMIT: Duration = Duration::from_secs(15);
const RUN_LIMIT: Duration = Duration::from_secs(10 * 60);
const REPARSE: u32 = 0x400;
const NO_WINDOW: u32 = 0x0800_0000;
const SKIPPED: [&str; 12] = [
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".turbo",
    ".venv",
    "venv",
    "__pycache__",
    ".cache",
    "coverage",
];

pub(crate) type Reply<T> = Result<T, &'static str>;

#[derive(Clone)]
pub(crate) struct Project {
    pub(crate) root: PathBuf,
    trusted: bool,
}

#[derive(Default)]
struct Projects {
    loaded: bool,
    order: Vec<String>,
    known: HashMap<String, Project>,
}

#[derive(Clone, Default)]
pub(crate) struct CodeState {
    projects: Arc<Mutex<Projects>>,
    running: Arc<Mutex<HashMap<String, u32>>>,
}

#[derive(Serialize)]
pub(crate) struct ProjectView {
    id: String,
    name: String,
    path: String,
    trusted: bool,
}

#[derive(Serialize)]
pub(crate) struct Change {
    path: String,
    status: String,
}

#[derive(Serialize)]
pub(crate) struct Status {
    git: bool,
    branch: Option<String>,
    changes: Vec<Change>,
}

#[derive(Serialize)]
pub(crate) struct Entry {
    name: String,
    path: String,
    directory: bool,
}

#[derive(Serialize)]
pub(crate) struct Document {
    path: String,
    content: String,
    digest: String,
}

#[derive(Serialize)]
pub(crate) struct Match {
    path: String,
    line: usize,
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Finished {
    exit_code: Option<i32>,
    output: String,
    truncated: bool,
    timed_out: bool,
}

fn view(id: &str, project: &Project) -> ProjectView {
    ProjectView {
        id: id.to_owned(),
        name: project
            .root
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        path: project.root.to_string_lossy().into_owned(),
        trusted: project.trusted,
    }
}

fn store_path(window: &WebviewWindow) -> Reply<PathBuf> {
    window
        .path()
        .app_local_data_dir()
        .map(|dir| dir.join(STORE))
        .map_err(|_| "failed")
}

fn project_id(root: &Path) -> String {
    digest(root.to_string_lossy().to_lowercase().as_bytes())
}

impl CodeState {
    fn load(&self, file: &Path) -> Reply<()> {
        let mut state = self.projects.lock().map_err(|_| "failed")?;
        if state.loaded {
            return Ok(());
        }
        state.loaded = true;
        let saved: Vec<(String, bool)> = fs::read(file)
            .ok()
            .and_then(|raw| serde_json::from_slice(&raw).ok())
            .unwrap_or_default();
        for (path, trusted) in saved.into_iter().take(MAX_PROJECTS) {
            let root = PathBuf::from(path);
            let id = project_id(&root);
            if state.known.contains_key(&id) {
                continue;
            }
            state.order.push(id.clone());
            state.known.insert(id, Project { root, trusted });
        }
        Ok(())
    }

    fn persist(state: &Projects, file: &Path) -> Reply<()> {
        let rows: Vec<(String, bool)> = state
            .order
            .iter()
            .filter_map(|id| state.known.get(id))
            .map(|project| (project.root.to_string_lossy().into_owned(), project.trusted))
            .collect();
        serde_json::to_vec(&rows)
            .ok()
            .and_then(|raw| fs::write(file, raw).ok())
            .ok_or("failed")
    }

    fn add(&self, root: PathBuf, file: &Path) -> Reply<ProjectView> {
        let mut state = self.projects.lock().map_err(|_| "failed")?;
        let known = state
            .known
            .iter()
            .find(|(_, project)| project.root == root)
            .map(|(id, _)| id.clone());
        let id = match known {
            Some(id) => id,
            None => {
                let id = project_id(&root);
                state.known.insert(
                    id.clone(),
                    Project {
                        root,
                        trusted: false,
                    },
                );
                id
            }
        };
        state.order.retain(|other| other != &id);
        state.order.insert(0, id.clone());
        while state.order.len() > MAX_PROJECTS {
            if let Some(old) = state.order.pop() {
                state.known.remove(&old);
            }
        }
        Self::persist(&state, file)?;
        state
            .known
            .get(&id)
            .map(|project| view(&id, project))
            .ok_or("failed")
    }

    fn project(&self, id: &str) -> Reply<Project> {
        let project = self
            .projects
            .lock()
            .map_err(|_| "failed")?
            .known
            .get(id)
            .cloned()
            .ok_or("missing")?;
        if local_path(&project.root) {
            Ok(project)
        } else {
            Err("missing")
        }
    }

    pub(crate) fn trusted(&self, id: &str) -> Reply<Project> {
        self.project(id)
            .and_then(|project| project.trusted.then_some(project).ok_or("untrusted"))
    }
}

fn secret(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    if matches!(
        name.as_str(),
        ".env.example" | ".env.sample" | ".env.template"
    ) {
        return false;
    }
    name == ".env"
        || name.starts_with(".env.")
        || name.starts_with("id_rsa")
        || name.starts_with("id_ed25519")
        || name.starts_with("id_ecdsa")
        || matches!(
            name.as_str(),
            ".npmrc" | ".netrc" | ".pypirc" | ".git-credentials" | "credentials.json"
        )
        || [".pem", ".key", ".pfx", ".p12", ".jks", ".keystore", ".kdbx"]
            .iter()
            .any(|suffix| name.ends_with(suffix))
}

fn resolve(root: &Path, relative: &str) -> Reply<PathBuf> {
    if relative.len() > 1_024
        || relative
            .chars()
            .any(|c| c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|'))
    {
        return Err("denied");
    }
    let mut path = root.to_path_buf();
    for part in Path::new(relative).components() {
        let Component::Normal(name) = part else {
            return Err("denied");
        };
        let text = name.to_str().ok_or("denied")?;
        if text.eq_ignore_ascii_case(".git") || text.ends_with(['.', ' ']) || text.contains('~') {
            return Err("denied");
        }
        path.push(name);
        if fs::symlink_metadata(&path).is_ok_and(|meta| meta.file_attributes() & REPARSE != 0) {
            return Err("denied");
        }
    }
    Ok(path)
}

fn resolve_file(root: &Path, relative: &str) -> Reply<PathBuf> {
    let path = resolve(root, relative)?;
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("denied")?;
    if path == root || secret(name) {
        return Err("denied");
    }
    Ok(path)
}

fn relative(root: &Path, path: &Path) -> Option<String> {
    path.strip_prefix(root)
        .ok()?
        .to_str()
        .map(|text| text.replace('\\', "/"))
}

fn digest(raw: &[u8]) -> String {
    Sha256::digest(raw)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn read_text(path: &Path, limit: u64) -> Reply<(String, String)> {
    let meta = fs::metadata(path).map_err(|_| "missing")?;
    if !meta.is_file() {
        return Err("missing");
    }
    if meta.len() > limit {
        return Err("large");
    }
    let raw = fs::read(path).map_err(|_| "failed")?;
    let digest = digest(&raw);
    if raw.contains(&0) {
        return Err("binary");
    }
    String::from_utf8(raw)
        .map(|text| (text, digest))
        .map_err(|_| "binary")
}

fn list(root: &Path, directory: &str) -> Reply<Vec<Entry>> {
    let path = resolve(root, directory)?;
    let mut entries: Vec<Entry> = fs::read_dir(&path)
        .map_err(|_| "missing")?
        .take(MAX_ENTRIES)
        .flatten()
        .filter_map(|item| {
            let meta = item.metadata().ok()?;
            let name = item.file_name().to_str()?.to_owned();
            if meta.file_attributes() & REPARSE != 0
                || (meta.is_dir() && SKIPPED.contains(&name.as_str()))
                || (meta.is_file() && secret(&name))
            {
                return None;
            }
            Some(Entry {
                path: relative(root, &item.path())?,
                name,
                directory: meta.is_dir(),
            })
        })
        .collect();
    entries.sort_by(|a, b| {
        b.directory
            .cmp(&a.directory)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

fn search(root: &Path, query: &str) -> Reply<Vec<Match>> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() || needle.len() > 200 {
        return Err("invalid");
    }
    let mut found = Vec::new();
    let mut pending = vec![String::new()];
    let mut scanned = 0;
    while let Some(directory) = pending.pop() {
        for entry in list(root, &directory).unwrap_or_default() {
            if entry.directory {
                pending.push(entry.path);
                continue;
            }
            scanned += 1;
            if scanned > MAX_SCANNED {
                return Ok(found);
            }
            if entry.path.to_lowercase().contains(&needle) {
                found.push(Match {
                    path: entry.path.clone(),
                    line: 0,
                    text: String::new(),
                });
            }
            if let Ok((text, _)) = read_text(&root.join(&entry.path), MAX_SEARCH_FILE) {
                for (index, line) in text.lines().enumerate() {
                    if found.len() >= MAX_MATCHES {
                        return Ok(found);
                    }
                    if line.to_lowercase().contains(&needle) {
                        found.push(Match {
                            path: entry.path.clone(),
                            line: index + 1,
                            text: line.trim().chars().take(240).collect(),
                        });
                    }
                }
            }
            if found.len() >= MAX_MATCHES {
                return Ok(found);
            }
        }
    }
    Ok(found)
}

fn write(root: &Path, target: &str, content: &str, expected: Option<&str>) -> Reply<String> {
    if content.len() > MAX_WRITE || content.contains('\0') {
        return Err("large");
    }
    let path = resolve_file(root, target)?;
    let current = match fs::read(&path) {
        Ok(raw) => Some(digest(&raw)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => return Err("failed"),
    };
    if current.as_deref() != expected {
        return Err("changed");
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "failed")?;
    }
    fs::write(&path, content).map_err(|_| "failed")?;
    Ok(digest(content.as_bytes()))
}

fn remove(root: &Path, target: &str, expected: &str) -> Reply<()> {
    let path = resolve_file(root, target)?;
    let raw = fs::read(&path).map_err(|_| "missing")?;
    if digest(&raw) != expected {
        return Err("changed");
    }
    fs::remove_file(&path).map_err(|_| "failed")
}

pub(crate) fn system_tool(name: &str) -> Reply<PathBuf> {
    env::var_os("SystemRoot")
        .map(|root| PathBuf::from(root).join("System32").join(name))
        .filter(|path| path.is_file())
        .ok_or("failed")
}

pub(crate) fn terminate(pid: u32) {
    if let Ok(tool) = system_tool("taskkill.exe") {
        let _ = Command::new(tool)
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .creation_flags(NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

fn collect(
    mut source: impl Read + Send + 'static,
    output: Arc<Mutex<(Vec<u8>, bool)>>,
    limit: usize,
    done: mpsc::Sender<()>,
) {
    std::thread::spawn(move || {
        let mut part = [0; 8_192];
        while let Ok(size) = source.read(&mut part) {
            if size == 0 {
                break;
            }
            if let Ok(mut output) = output.lock() {
                let room = limit.saturating_sub(output.0.len());
                output.0.extend_from_slice(&part[..size.min(room)]);
                output.1 |= size > room;
            }
        }
        let _ = done.send(());
    });
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn MultiByteToWideChar(
        page: u32,
        flags: u32,
        source: *const u8,
        source_length: i32,
        target: *mut u16,
        target_length: i32,
    ) -> i32;
}

fn oem_text(raw: &[u8]) -> Option<String> {
    let length = i32::try_from(raw.len()).ok()?;
    let mut wide = vec![0u16; raw.len()];
    let written =
        unsafe { MultiByteToWideChar(1, 0, raw.as_ptr(), length, wide.as_mut_ptr(), length) };
    (written > 0).then(|| String::from_utf16_lossy(&wide[..written as usize]))
}

fn console_text(raw: &[u8]) -> String {
    raw.split_inclusive(|byte| *byte == b'\n')
        .map(|line| match std::str::from_utf8(line) {
            Ok(text) => text.to_owned(),
            Err(_) => oem_text(line).unwrap_or_else(|| String::from_utf8_lossy(line).into_owned()),
        })
        .collect()
}

fn execute(
    mut command: Command,
    limit: Duration,
    capacity: usize,
    started: impl FnOnce(u32),
) -> Reply<Finished> {
    let mut child = command
        .creation_flags(NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "failed")?;
    started(child.id());
    let output = Arc::new(Mutex::new((Vec::new(), false)));
    let (done, finished) = mpsc::channel();
    if let Some(source) = child.stdout.take() {
        collect(source, output.clone(), capacity, done.clone());
    }
    if let Some(source) = child.stderr.take() {
        collect(source, output.clone(), capacity, done);
    }
    let deadline = Instant::now() + limit;
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() >= deadline => {
                timed_out = true;
                terminate(child.id());
                let _ = child.kill();
                break child.wait().ok();
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(40)),
            Err(_) => return Err("failed"),
        }
    };
    for _ in 0..2 {
        if finished.recv_timeout(Duration::from_secs(2)).is_err() {
            break;
        }
    }
    let output = output.lock().map_err(|_| "failed")?;
    Ok(Finished {
        exit_code: status.and_then(|status| status.code()),
        output: console_text(&output.0),
        truncated: output.1,
        timed_out,
    })
}

fn git(root: &Path, arguments: &[&str], capacity: usize) -> Reply<String> {
    let mut command = Command::new("git");
    command
        .args(["-c", "core.fsmonitor=false", "-c", "core.quotepath=false"])
        .args(arguments)
        .current_dir(root)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0");
    let finished = execute(command, GIT_LIMIT, capacity, |_| ())?;
    if finished.exit_code == Some(0) {
        Ok(finished.output)
    } else {
        Err("failed")
    }
}

fn status(root: &Path) -> Status {
    let Ok(raw) = git(
        root,
        &[
            "status",
            "--porcelain=v1",
            "--branch",
            "--untracked-files=all",
            "-z",
            "--",
            ".",
        ],
        MAX_DIFF,
    ) else {
        return Status {
            git: false,
            branch: None,
            changes: Vec::new(),
        };
    };
    let prefix = git(root, &["rev-parse", "--show-prefix"], 4_096).unwrap_or_default();
    let prefix = prefix.trim();
    let mut branch = None;
    let mut changes = Vec::new();
    let mut rows = raw.split('\0');
    while let Some(row) = rows.next() {
        if let Some(head) = row.strip_prefix("## ") {
            let head = head.strip_prefix("No commits yet on ").unwrap_or(head);
            branch = head
                .split("...")
                .next()
                .map(|name| name.chars().take(200).collect());
        } else if row.len() > 3 && row.is_char_boundary(3) {
            let code = row[..2].trim().to_owned();
            if code.starts_with(['R', 'C']) {
                rows.next();
            }
            let Some(path) = row[3..].strip_prefix(prefix) else {
                continue;
            };
            if changes.len() < MAX_CHANGES && !path.rsplit('/').next().is_some_and(secret) {
                changes.push(Change {
                    path: path.to_owned(),
                    status: code,
                });
            }
        }
    }
    Status {
        git: true,
        branch,
        changes,
    }
}

fn diff(root: &Path, target: &str) -> Reply<String> {
    resolve_file(root, target)?;
    let common = [
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--relative",
    ];
    let with = |tail: &[&str]| {
        let arguments: Vec<&str> = common.iter().chain(tail).copied().collect();
        git(root, &arguments, MAX_DIFF)
    };
    with(&["HEAD", "--", target]).or_else(|_| with(&["--cached", "--", target]))
}

pub(crate) fn allowed(window: &WebviewWindow) -> Reply<()> {
    if crate::packaged_workspace_window(window) {
        Ok(())
    } else {
        Err("denied")
    }
}

pub(crate) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Reply<T> + Send + 'static,
) -> Reply<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| "failed")?
}

#[tauri::command]
pub(crate) fn desktop_code_projects(
    window: WebviewWindow,
    code: State<'_, CodeState>,
) -> Reply<Vec<ProjectView>> {
    allowed(&window)?;
    code.load(&store_path(&window)?)?;
    let state = code.projects.lock().map_err(|_| "failed")?;
    Ok(state
        .order
        .iter()
        .filter_map(|id| state.known.get(id).map(|project| view(id, project)))
        .collect())
}

#[tauri::command]
pub(crate) async fn desktop_code_open(
    window: WebviewWindow,
    code: State<'_, CodeState>,
) -> Reply<Option<ProjectView>> {
    allowed(&window)?;
    let file = store_path(&window)?;
    code.load(&file)?;
    let Some(root) = pick(&window).await? else {
        return Ok(None);
    };
    if !local_path(&root) {
        return Err("denied");
    }
    code.add(root, &file).map(Some)
}

#[tauri::command]
pub(crate) fn desktop_code_forget(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
) -> Reply<()> {
    allowed(&window)?;
    let mut state = code.projects.lock().map_err(|_| "failed")?;
    state.known.remove(&project);
    state.order.retain(|id| id != &project);
    CodeState::persist(&state, &store_path(&window)?)
}

#[tauri::command]
pub(crate) fn desktop_code_reveal(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
) -> Reply<()> {
    allowed(&window)?;
    let root = code.project(&project)?.root;
    if !root.is_dir() {
        return Err("missing");
    }
    let folder = format!("{}\\", root.to_string_lossy().trim_end_matches('\\'));
    crate::official_web::open_system_browser(&folder).map_err(|_| "failed")
}

#[tauri::command]
pub(crate) async fn desktop_code_trust(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    russian: bool,
) -> Reply<bool> {
    allowed(&window)?;
    let current = code.project(&project)?;
    if current.trusted {
        return Ok(true);
    }
    if process_is_elevated()? {
        return Err("elevated");
    }
    let owner = trusted_owner(&window)?;
    let root = current.root.display();
    let text: Vec<u16> = if russian {
        format!(
            "Доверять этой папке?\n\n{root}\n\nGenyxo сможет читать файлы проекта, запускать Git и, после вашего подтверждения каждого действия, менять файлы и выполнять команды. Команды работают с правами вашей учётной записи Windows, без изоляции. Файлы, которые читает агент, отправляются в Genyxo и выбранной модели."
        )
    } else {
        format!(
            "Trust this folder?\n\n{root}\n\nGenyxo will be able to read project files, run Git and, after you confirm each action, change files and run commands. Commands run with your Windows account permissions, without isolation. Files the agent reads are sent to Genyxo and the selected model."
        )
    }
    .encode_utf16()
    .chain([0])
    .collect();
    let accepted = blocking(move || {
        let answer = unsafe {
            MessageBoxW(
                Some(HWND(owner as *mut _)),
                PCWSTR(text.as_ptr()),
                w!("Genyxo Desktop"),
                MB_OKCANCEL | MB_DEFBUTTON2 | MB_ICONQUESTION | MB_SETFOREGROUND,
            )
        };
        Ok(answer == IDOK)
    })
    .await?;
    if accepted {
        let mut state = code.projects.lock().map_err(|_| "failed")?;
        state.known.get_mut(&project).ok_or("missing")?.trusted = true;
        CodeState::persist(&state, &store_path(&window)?)?;
    }
    Ok(accepted)
}

#[tauri::command]
pub(crate) async fn desktop_code_status(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
) -> Reply<Status> {
    allowed(&window)?;
    let root = code.trusted(&project)?.root;
    blocking(move || Ok(status(&root))).await
}

#[tauri::command]
pub(crate) async fn desktop_code_diff(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
) -> Reply<String> {
    allowed(&window)?;
    let root = code.trusted(&project)?.root;
    blocking(move || diff(&root, &path)).await
}

#[tauri::command]
pub(crate) async fn desktop_code_list(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
) -> Reply<Vec<Entry>> {
    allowed(&window)?;
    let root = code.project(&project)?.root;
    blocking(move || list(&root, &path)).await
}

#[tauri::command]
pub(crate) async fn desktop_code_read(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
) -> Reply<Document> {
    allowed(&window)?;
    let root = code.project(&project)?.root;
    blocking(move || {
        let file = resolve_file(&root, &path)?;
        let (content, digest) = read_text(&file, MAX_READ)?;
        Ok(Document {
            path: relative(&root, &file).ok_or("denied")?,
            content,
            digest,
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_code_search(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    query: String,
) -> Reply<Vec<Match>> {
    allowed(&window)?;
    let root = code.project(&project)?.root;
    blocking(move || search(&root, &query)).await
}

#[tauri::command]
pub(crate) async fn desktop_code_write(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
    content: String,
    expected: Option<String>,
) -> Reply<String> {
    allowed(&window)?;
    let root = code.trusted(&project)?.root;
    blocking(move || write(&root, &path, &content, expected.as_deref())).await
}

#[tauri::command]
pub(crate) async fn desktop_code_remove(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
    expected: String,
) -> Reply<()> {
    allowed(&window)?;
    let root = code.trusted(&project)?.root;
    blocking(move || remove(&root, &path, &expected)).await
}

fn shell(root: &Path, line: &str) -> Reply<Command> {
    if line.trim().is_empty() || line.len() > MAX_COMMAND || line.chars().any(char::is_control) {
        return Err("invalid");
    }
    let program = system_tool("cmd.exe")?;
    let mut command = Command::new(&program);
    command
        .raw_arg(format!(
            "/D /V:ON /S /C \"chcp 65001 >nul & \"{}\" /D /V:OFF /S /C \"!GENYXO_COMMAND!\"\"",
            program.display()
        ))
        .env("GENYXO_COMMAND", line)
        .current_dir(root);
    Ok(command)
}

#[tauri::command]
pub(crate) async fn desktop_code_run(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    run: String,
    command: String,
) -> Reply<Finished> {
    allowed(&window)?;
    if process_is_elevated()? {
        return Err("elevated");
    }
    let root = code.trusted(&project)?.root;
    let command = shell(&root, &command)?;
    let running = code.running.clone();
    blocking(move || {
        let result = execute(command, RUN_LIMIT, MAX_OUTPUT, |pid| {
            if let Ok(mut running) = running.lock() {
                running.insert(run.clone(), pid);
            }
        });
        if let Ok(mut running) = running.lock() {
            running.remove(&run);
        }
        result
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_code_cancel(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    run: String,
) -> Reply<()> {
    allowed(&window)?;
    let pid = code
        .running
        .lock()
        .map_err(|_| "failed")?
        .get(&run)
        .copied();
    if let Some(pid) = pid {
        blocking(move || {
            terminate(pid);
            Ok(())
        })
        .await?;
    }
    Ok(())
}

impl CodeState {
    pub(crate) fn close(&self) {
        let pids: Vec<u32> = self
            .running
            .lock()
            .map(|running| running.values().copied().collect())
            .unwrap_or_default();
        pids.into_iter().for_each(terminate);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_windows_auth::random;

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let root = env::temp_dir().join(format!("genyxo-code-{}", random().unwrap()));
            fs::create_dir_all(root.join("src")).unwrap();
            fs::write(root.join("src/sum.ts"), "return a - b;\r\n").unwrap();
            fs::write(root.join(".env"), "TOKEN=fixture").unwrap();
            Self(root)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn paths_never_leave_the_project_or_reach_secrets() {
        let root = Fixture::new();
        for bad in [
            "../x",
            "/x",
            "C:/x",
            "a/../../x",
            ".git/config",
            ".GIT/hooks/x",
            "a:stream",
            ".env",
            "src/key.pem",
            "GIT~1/config",
            ".git./config",
            "",
        ] {
            assert!(resolve_file(&root.0, bad).is_err(), "{bad}");
        }
        assert!(resolve_file(&root.0, "src/sum.ts").is_ok());
        assert!(resolve_file(&root.0, ".env.example").is_ok());
        assert!(
            list(&root.0, "")
                .unwrap()
                .iter()
                .all(|entry| entry.name != ".env")
        );
        assert!(search(&root.0, "fixture").unwrap().is_empty());
        assert_eq!(search(&root.0, "A - B").unwrap()[0].line, 1);
    }

    #[test]
    fn write_requires_the_version_the_user_reviewed() {
        let root = Fixture::new();
        let (_, before) = read_text(&root.0.join("src/sum.ts"), MAX_READ).unwrap();
        assert_eq!(write(&root.0, "src/sum.ts", "x", None), Err("changed"));
        assert_eq!(write(&root.0, "src/sum.ts", "x", Some("0")), Err("changed"));
        let after = write(&root.0, "src/sum.ts", "x", Some(&before)).unwrap();
        assert_eq!(fs::read_to_string(root.0.join("src/sum.ts")).unwrap(), "x");
        assert!(write(&root.0, "new/deep.ts", "y", None).is_ok());
        assert_eq!(remove(&root.0, "src/sum.ts", &before), Err("changed"));
        assert!(remove(&root.0, "src/sum.ts", &after).is_ok());
    }

    #[test]
    fn command_reports_exit_code_output_and_timeout() {
        let root = Fixture::new();
        let run = |line: &str, limit| {
            execute(shell(&root.0, line).unwrap(), limit, 1_024, |_| ()).unwrap()
        };
        let ok = run("echo \"привет\" & exit 3", Duration::from_secs(10));
        assert_eq!(ok.exit_code, Some(3));
        assert!(ok.output.contains("привет"));
        let exact = run(
            "echo \"a&b|c\" 100%! x^&y 日本€ & echo next>made.txt & exit 4",
            Duration::from_secs(10),
        );
        assert_eq!(exact.exit_code, Some(4));
        assert_eq!(exact.output.trim(), "\"a&b|c\" 100%! x&y 日本€");
        assert_eq!(
            fs::read_to_string(root.0.join("made.txt")).unwrap().trim(),
            "next"
        );
        assert_eq!(console_text("путь\n".as_bytes()), "путь\n");
        let slow = run("ping -n 30 127.0.0.1", Duration::from_millis(400));
        assert!(slow.timed_out);
        assert!(shell(&root.0, "a\nb").is_err());
    }

    #[test]
    fn untrusted_project_cannot_run_git_write_or_execute() {
        let root = Fixture::new();
        let code = CodeState::default();
        let file = root.0.join("store.json");
        let project = code.add(root.0.clone(), &file).unwrap();
        assert!(code.project(&project.id).is_ok());
        assert!(matches!(code.trusted(&project.id), Err("untrusted")));
        assert!(matches!(code.project("other"), Err("missing")));
        let again = CodeState::default();
        again.load(&file).unwrap();
        assert_eq!(again.projects.lock().unwrap().order, [project.id]);
    }
}
