pub(crate) use crate::os::process::{shell, terminate};
use crate::{
    code_remote::{self, Folders, Hosts, Remote},
    code_tasks::Tasks,
    menu_folder::{local_path, pick, pick_file},
    menu_terminal::process_is_elevated,
    os::{
        dialogs::consent,
        files::linked,
        process::{oem_text, quiet},
    },
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{ErrorKind, Read, Seek, Write},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex, mpsc},
    time::{Duration, Instant},
};
use tauri::{Manager, State, WebviewWindow};

const STORE: &str = "code-projects.json";
const SSH_FILE: &str = "code-ssh.txt";
const MAX_PROJECTS: usize = 24;
const MAX_BRANCHES: usize = 300;
const MAX_FILES: usize = 5_000;
pub(crate) const MAX_ENTRIES: usize = 2_000;
pub(crate) const MAX_READ: u64 = 512 * 1024;
pub(crate) const MAX_WRITE: usize = 1024 * 1024;
const MAX_SEARCH_FILE: u64 = 512 * 1024;
const MAX_SCANNED: usize = 20_000;
pub(crate) const MAX_MATCHES: usize = 100;
const MAX_CHANGES: usize = 500;
pub(crate) const MAX_OUTPUT: usize = 64 * 1024;
const MAX_DIFF: usize = 512 * 1024;
const MAX_COMMAND: usize = 2_000;
const GIT_LIMIT: Duration = Duration::from_secs(15);
pub(crate) const CHECKOUT_LIMIT: Duration = Duration::from_secs(180);
pub(crate) const RUN_LIMIT: Duration = Duration::from_secs(10 * 60);
pub(crate) const SKIPPED: [&str; 12] = [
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

#[derive(Clone, Copy, Default, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Mode {
    #[default]
    Ask,
    Edits,
    Full,
}

#[derive(Clone)]
pub(crate) struct Project {
    pub(crate) root: PathBuf,
    trusted: bool,
    mode: Mode,
    host: Option<String>,
}

impl Project {
    fn remote(&self) -> Option<Remote> {
        self.host.as_ref().map(|host| Remote {
            host: host.clone(),
            root: self.root.to_string_lossy().into_owned(),
        })
    }

    pub(crate) fn local(&self) -> bool {
        self.host.is_none()
    }

    #[cfg(test)]
    pub(crate) fn fixture(root: PathBuf) -> Self {
        Self {
            root,
            trusted: true,
            mode: Mode::Ask,
            host: None,
        }
    }

    fn place(&self) -> String {
        match &self.host {
            Some(host) => format!("{host}: {}", self.root.display()),
            None => self.root.display().to_string(),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Saved {
    path: String,
    trusted: bool,
    #[serde(default)]
    mode: Mode,
    #[serde(default)]
    host: Option<String>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Stored {
    Plain((String, bool)),
    Full(Saved),
}

impl From<Stored> for Saved {
    fn from(value: Stored) -> Self {
        match value {
            Stored::Plain((path, trusted)) => Self {
                path,
                trusted,
                mode: Mode::Ask,
                host: None,
            },
            Stored::Full(saved) => saved,
        }
    }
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
    permits: Arc<Mutex<HashSet<String>>>,
    pub(crate) tasks: Tasks,
}

#[derive(Serialize)]
pub(crate) struct ProjectView {
    id: String,
    name: String,
    path: String,
    trusted: bool,
    mode: Mode,
    host: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct Branch {
    name: String,
    current: bool,
    worktree: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct Change {
    pub(crate) path: String,
    pub(crate) status: String,
}

#[derive(Serialize)]
pub(crate) struct Status {
    pub(crate) git: bool,
    pub(crate) branch: Option<String>,
    pub(crate) changes: Vec<Change>,
}

#[derive(Serialize)]
pub(crate) struct Entry {
    pub(crate) name: String,
    pub(crate) path: String,
    pub(crate) directory: bool,
}

#[derive(Serialize)]
pub(crate) struct Document {
    path: String,
    content: String,
    digest: String,
}

#[derive(Serialize)]
pub(crate) struct Match {
    pub(crate) path: String,
    pub(crate) line: usize,
    pub(crate) text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Finished {
    pub(crate) exit_code: Option<i32>,
    pub(crate) output: String,
    pub(crate) truncated: bool,
    pub(crate) timed_out: bool,
}

pub(crate) struct Raw {
    pub(crate) exit_code: Option<i32>,
    pub(crate) output: Vec<u8>,
    pub(crate) errors: Vec<u8>,
    pub(crate) truncated: bool,
    pub(crate) timed_out: bool,
}

pub(crate) enum Input {
    Closed,
    Held,
    Bytes(Vec<u8>),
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
        mode: project.mode,
        host: project.host.clone(),
    }
}

fn store_path(window: &WebviewWindow) -> Reply<PathBuf> {
    window
        .path()
        .app_local_data_dir()
        .map(|dir| dir.join(STORE))
        .map_err(|_| "failed")
}

fn project_id(root: &Path, host: Option<&str>) -> String {
    let path = root.to_string_lossy();
    match host {
        Some(host) => digest(format!("{host}\n{path}").as_bytes()),
        None => digest(path.to_lowercase().as_bytes()),
    }
}

impl CodeState {
    fn load(&self, file: &Path) -> Reply<()> {
        let mut state = self.projects.lock().map_err(|_| "failed")?;
        if state.loaded {
            return Ok(());
        }
        state.loaded = true;
        if let Ok(path) = fs::read_to_string(file.with_file_name(SSH_FILE)) {
            let path = PathBuf::from(path);
            if code_remote::valid_config(&path) {
                code_remote::use_config(Some(path))?;
            }
        }
        let saved: Vec<Stored> = fs::read(file)
            .ok()
            .and_then(|raw| serde_json::from_slice(&raw).ok())
            .unwrap_or_default();
        for saved in saved.into_iter().take(MAX_PROJECTS).map(Saved::from) {
            let root = PathBuf::from(&saved.path);
            let id = project_id(&root, saved.host.as_deref());
            if state.known.contains_key(&id)
                || saved.host.as_deref().is_some_and(|host| {
                    !code_remote::valid_host(host) || !code_remote::valid_root(&saved.path)
                })
            {
                continue;
            }
            state.order.push(id.clone());
            state.known.insert(
                id,
                Project {
                    root,
                    trusted: saved.trusted,
                    mode: if saved.trusted { saved.mode } else { Mode::Ask },
                    host: saved.host,
                },
            );
        }
        Ok(())
    }

    fn persist(state: &Projects, file: &Path) -> Reply<()> {
        let rows: Vec<Saved> = state
            .order
            .iter()
            .filter_map(|id| state.known.get(id))
            .map(|project| Saved {
                path: project.root.to_string_lossy().into_owned(),
                trusted: project.trusted,
                mode: project.mode,
                host: project.host.clone(),
            })
            .collect();
        serde_json::to_vec(&rows)
            .ok()
            .and_then(|raw| fs::write(file, raw).ok())
            .ok_or("failed")
    }

    fn add(
        &self,
        root: PathBuf,
        host: Option<String>,
        inherited: Option<&Project>,
        file: &Path,
    ) -> Reply<ProjectView> {
        let mut state = self.projects.lock().map_err(|_| "failed")?;
        let known = state
            .known
            .iter()
            .find(|(_, project)| project.root == root && project.host == host)
            .map(|(id, _)| id.clone());
        let id = match known {
            Some(id) => id,
            None => {
                let id = project_id(&root, host.as_deref());
                state.known.insert(
                    id.clone(),
                    Project {
                        root,
                        trusted: inherited.is_some_and(|project| project.trusted),
                        mode: match inherited.map(|project| project.mode) {
                            Some(Mode::Edits) => Mode::Edits,
                            _ => Mode::Ask,
                        },
                        host,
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
        if project.host.is_some() || local_path(&project.root) {
            Ok(project)
        } else {
            Err("missing")
        }
    }

    pub(crate) fn trusted(&self, id: &str) -> Reply<Project> {
        self.project(id)
            .and_then(|project| project.trusted.then_some(project).ok_or("untrusted"))
    }

    fn permit(&self, id: &str) -> Reply<()> {
        self.permits
            .lock()
            .map_err(|_| "failed")?
            .insert(id.to_owned());
        Ok(())
    }

    fn revoke(&self, id: &str) -> Reply<()> {
        self.permits.lock().map_err(|_| "failed")?.remove(id);
        Ok(())
    }

    fn permitted(&self, id: &str, project: &Project) -> Reply<bool> {
        Ok(project.mode == Mode::Full || self.permits.lock().map_err(|_| "failed")?.contains(id))
    }

    pub(crate) fn trusted_local(&self, id: &str) -> Reply<Project> {
        self.trusted(id)
            .and_then(|project| project.host.is_none().then_some(project).ok_or("remote"))
    }
}

pub(crate) fn secret(name: &str) -> bool {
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
        || relative.chars().any(|c| {
            c.is_control()
                || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|')
                || crate::os::files::unseen(c)
        })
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
        if fs::symlink_metadata(&path).is_ok_and(|meta| linked(&meta)) {
            return Err("denied");
        }
    }
    Ok(path)
}

pub(crate) fn resolve_file(root: &Path, relative: &str) -> Reply<PathBuf> {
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

pub(crate) fn digest(raw: &[u8]) -> String {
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
            if linked(&meta)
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

fn inside(root: &Path, file: &fs::File) -> bool {
    let (Ok(root), Some(place)) = (root.canonicalize(), crate::os::files::place(file)) else {
        return false;
    };
    file.metadata().is_ok_and(|meta| meta.is_file()) && place.starts_with(root)
}

fn write(root: &Path, target: &str, content: &str, expected: Option<&str>) -> Reply<String> {
    if content.len() > MAX_WRITE || content.contains('\0') {
        return Err("large");
    }
    let path = resolve_file(root, target)?;
    if expected.is_none()
        && let Some(parent) = path.parent()
    {
        fs::create_dir_all(parent).map_err(|_| "failed")?;
    }
    let mut options = fs::OpenOptions::new();
    options
        .read(true)
        .write(true)
        .create_new(expected.is_none());
    crate::os::files::stay(&mut options);
    let mut file = options.open(&path).map_err(|error| match error.kind() {
        ErrorKind::NotFound | ErrorKind::AlreadyExists => "changed",
        _ => "failed",
    })?;
    if !inside(root, &file) {
        return Err("denied");
    }
    if let Some(expected) = expected {
        let mut raw = Vec::new();
        file.read_to_end(&mut raw).map_err(|_| "failed")?;
        if digest(&raw) != expected {
            return Err("changed");
        }
        file.set_len(0)
            .and_then(|()| file.rewind())
            .map_err(|_| "failed")?;
    }
    file.write_all(content.as_bytes()).map_err(|_| "failed")?;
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

pub(crate) fn console_text(raw: &[u8]) -> String {
    raw.split_inclusive(|byte| *byte == b'\n')
        .map(|line| match std::str::from_utf8(line) {
            Ok(text) => text.to_owned(),
            Err(_) => oem_text(line).unwrap_or_else(|| String::from_utf8_lossy(line).into_owned()),
        })
        .collect()
}

pub(crate) fn launch(
    mut command: Command,
    limit: Duration,
    capacity: usize,
    input: Input,
    merged: bool,
    started: impl FnOnce(u32),
) -> Reply<Raw> {
    let mut child = quiet(&mut command)
        .stdin(match input {
            Input::Closed => Stdio::null(),
            Input::Held | Input::Bytes(_) => Stdio::piped(),
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "failed")?;
    started(child.id());
    let output = Arc::new(Mutex::new((Vec::new(), false)));
    let errors = if merged {
        output.clone()
    } else {
        Arc::new(Mutex::new((Vec::new(), false)))
    };
    let (done, finished) = mpsc::channel();
    if let Some(source) = child.stdout.take() {
        collect(source, output.clone(), capacity, done.clone());
    }
    if let Some(source) = child.stderr.take() {
        collect(source, errors.clone(), capacity, done);
    }
    let held = match input {
        Input::Bytes(bytes) => {
            if let Some(mut target) = child.stdin.take() {
                std::thread::spawn(move || target.write_all(&bytes));
            }
            None
        }
        _ => child.stdin.take(),
    };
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
            Ok(None) => std::thread::sleep(Duration::from_millis(15)),
            Err(_) => return Err("failed"),
        }
    };
    drop(held);
    for _ in 0..2 {
        if finished.recv_timeout(Duration::from_secs(2)).is_err() {
            break;
        }
    }
    let output = output.lock().map_err(|_| "failed")?.clone();
    let errors = if merged {
        Vec::new()
    } else {
        errors.lock().map_err(|_| "failed")?.0.clone()
    };
    Ok(Raw {
        exit_code: status.and_then(|status| status.code()),
        output: output.0,
        errors,
        truncated: output.1,
        timed_out,
    })
}

fn execute(
    command: Command,
    limit: Duration,
    capacity: usize,
    started: impl FnOnce(u32),
) -> Reply<Finished> {
    let raw = launch(command, limit, capacity, Input::Closed, true, started)?;
    Ok(Finished {
        exit_code: raw.exit_code,
        output: console_text(&raw.output),
        truncated: raw.truncated,
        timed_out: raw.timed_out,
    })
}

fn git_command(project: &Project, arguments: &[&str]) -> Reply<Command> {
    let command = match project.remote() {
        Some(remote) => remote.git(arguments)?,
        None => {
            let mut command = Command::new("git");
            command
                .args(["-c", "core.fsmonitor=false", "-c", "core.quotepath=false"])
                .args(arguments)
                .current_dir(&project.root)
                .env("LC_ALL", "C")
                .env("GIT_OPTIONAL_LOCKS", "0")
                .env("GIT_TERMINAL_PROMPT", "0");
            command
        }
    };
    Ok(command)
}

pub(crate) fn git_raw(
    project: &Project,
    arguments: &[&str],
    capacity: usize,
    limit: Duration,
) -> Reply<Raw> {
    let command = git_command(project, arguments)?;
    launch(command, limit, capacity, Input::Closed, false, |_| ())
}

pub(crate) fn git_input(project: &Project, arguments: &[&str], input: Vec<u8>) -> Reply<Raw> {
    let command = git_command(project, arguments)?;
    launch(
        command,
        CHECKOUT_LIMIT,
        64 * 1024,
        Input::Bytes(input),
        false,
        |_| (),
    )
}

pub(crate) fn git(project: &Project, arguments: &[&str], capacity: usize) -> Reply<String> {
    let result = git_raw(project, arguments, capacity, GIT_LIMIT)?;
    if result.exit_code == Some(0) {
        Ok(console_text(&result.output))
    } else {
        Err("failed")
    }
}

pub(crate) fn repository_site(address: &str) -> Option<String> {
    let rest = address
        .strip_prefix("https://")
        .or_else(|| address.strip_prefix("ssh://"))
        .unwrap_or(address);
    let rest = rest
        .split_once('@')
        .filter(|(user, _)| !user.contains('/'))
        .map_or(rest, |(_, rest)| rest);
    let split = rest.find(['/', ':'])?;
    let (host, path) = (&rest[..split], &rest[split + 1..]);
    let path = path.trim_end_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    let plain = |part: &str| {
        !part.is_empty()
            && !part.starts_with('.')
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    };
    let parts = path.split('/').count();
    (["github.com", "gitlab.com", "bitbucket.org"].contains(&host)
        && (2..=6).contains(&parts)
        && path.split('/').all(plain))
    .then(|| format!("https://{host}/{path}"))
}

pub(crate) fn branch_name(project: &Project, name: &str) -> Reply<()> {
    if name.is_empty() || name.len() > 200 || name.starts_with('-') || name.contains("@{") {
        return Err("invalid");
    }
    git(project, &["check-ref-format", "--branch", name], 4_096)
        .map(|_| ())
        .map_err(|_| "invalid")
}

fn checkout_failure(result: &Raw) -> &'static str {
    let errors = String::from_utf8_lossy(&result.errors);
    if errors.contains("would be overwritten") || errors.contains("commit your changes or stash") {
        "dirty"
    } else if errors.contains("already used by worktree")
        || errors.contains("already checked out at")
    {
        "busy"
    } else if errors.contains("already exists") {
        "exists"
    } else {
        "failed"
    }
}

fn foreign_filters(project: &Project) -> Reply<bool> {
    let found = git_raw(
        project,
        &[
            "config",
            "--local",
            "--includes",
            "--get-regexp",
            r"^filter\..*\.(smudge|process)$",
        ],
        16 * 1024,
        GIT_LIMIT,
    )?;
    Ok(console_text(&found.output).lines().any(|line| {
        line.split_once(' ')
            .is_some_and(|(_, value)| !value.trim_start().starts_with("git-lfs "))
    }))
}

pub(crate) fn checkout(project: &Project, arguments: &[&str]) -> Reply<()> {
    if foreign_filters(project)? {
        return Err("filters");
    }
    let quiet = ["-c", "core.hooksPath=/dev/null"];
    let arguments = [&quiet, arguments].concat();
    let result = git_raw(project, &arguments, 64 * 1024, CHECKOUT_LIMIT)?;
    if result.exit_code == Some(0) {
        Ok(())
    } else {
        Err(checkout_failure(&result))
    }
}

fn branches(project: &Project) -> Reply<Vec<Branch>> {
    let raw = git(
        project,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            &format!("--count={MAX_BRANCHES}"),
            "--format=%(HEAD)%09%(refname:short)%09%(worktreepath)",
            "refs/heads",
        ],
        256 * 1024,
    )?;
    Ok(raw
        .lines()
        .filter_map(|row| {
            let mut parts = row.splitn(3, '\t');
            let current = parts.next()? == "*";
            let name = parts.next()?.to_owned();
            let worktree = parts
                .next()
                .filter(|path| !path.is_empty() && !current)
                .map(str::to_owned);
            Some(Branch {
                name,
                current,
                worktree,
            })
        })
        .collect())
}

fn switch(project: &Project, name: &str, create: bool) -> Reply<()> {
    branch_name(project, name)?;
    if create {
        checkout(project, &["switch", "-c", name])
    } else {
        checkout(project, &["switch", "--no-guess", name])
    }
}

fn slug(name: &str) -> String {
    let text: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .take(60)
        .collect();
    text.trim_matches('-').to_owned()
}

fn worktree(project: &Project, name: &str, home: &Path) -> Reply<PathBuf> {
    branch_name(project, name)?;
    let folder = format!(
        "{}-{}",
        project
            .root
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        slug(name)
    );
    let prefix = git(project, &["rev-parse", "--show-prefix"], 4_096)?;
    let prefix = prefix.trim().trim_end_matches('/');
    if project.host.is_some() {
        let home = project.remote().ok_or("failed")?.home()?;
        let path = format!("{home}/.genyxo/worktrees/{folder}");
        checkout(project, &["worktree", "add", "-b", name, &path])?;
        return Ok(PathBuf::from(if prefix.is_empty() {
            path
        } else {
            format!("{path}/{prefix}")
        }));
    }
    let path = home.join(".genyxo").join("worktrees").join(folder);
    if path.exists() {
        return Err("exists");
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "failed")?;
    }
    checkout(
        project,
        &[
            "worktree",
            "add",
            "-b",
            name,
            path.to_str().ok_or("failed")?,
        ],
    )?;
    Ok(prefix
        .split('/')
        .filter(|part| !part.is_empty())
        .fold(path, |path, part| path.join(part)))
}

#[derive(Serialize)]
pub(crate) struct Copy {
    name: String,
    path: String,
    source: String,
    branch: Option<String>,
    bytes: u64,
    changed: u64,
    edits: Option<usize>,
}

fn copies_home(window: &WebviewWindow) -> Reply<PathBuf> {
    window
        .path()
        .home_dir()
        .map(|home| home.join(".genyxo").join("worktrees"))
        .map_err(|_| "failed")
}

fn copy_source(path: &Path) -> Option<PathBuf> {
    let link = fs::read_to_string(path.join(".git")).ok()?;
    let mark = PathBuf::from(link.trim().strip_prefix("gitdir: ")?);
    let folder = mark.parent()?;
    let git = folder.parent()?;
    (folder.file_name()? == "worktrees" && git.file_name()? == ".git")
        .then(|| git.parent().map(Path::to_path_buf))
        .flatten()
}

fn copy_project(home: &Path, name: &str) -> Reply<Project> {
    let mut parts = Path::new(name).components();
    if !matches!(
        (parts.next(), parts.next()),
        (Some(Component::Normal(_)), None)
    ) {
        return Err("invalid");
    }
    let root = home.join(name);
    if !local_path(&root) || copy_source(&root).is_none() {
        return Err("missing");
    }
    Ok(Project {
        root,
        trusted: true,
        mode: Mode::Ask,
        host: None,
    })
}

fn copies(home: &Path) -> Vec<Copy> {
    fs::read_dir(home)
        .into_iter()
        .flatten()
        .flatten()
        .take(MAX_BRANCHES)
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_owned();
            let project = copy_project(home, &name).ok()?;
            let changed = entry
                .metadata()
                .ok()?
                .modified()
                .ok()?
                .duration_since(std::time::UNIX_EPOCH)
                .ok()?;
            let branch = git(&project, &["branch", "--show-current"], 4_096).ok();
            let edits = git(&project, &["status", "--porcelain"], 256 * 1024)
                .ok()
                .map(|text| text.lines().count());
            Some(Copy {
                source: copy_source(&project.root)?.to_string_lossy().into_owned(),
                path: project.root.to_string_lossy().into_owned(),
                bytes: crate::desktop_prefs::folder_size(&project.root),
                branch: branch
                    .map(|name| name.trim().to_owned())
                    .filter(|name| !name.is_empty()),
                changed: u64::try_from(changed.as_millis()).unwrap_or(u64::MAX),
                edits,
                name,
            })
        })
        .collect()
}

fn remove_copy(home: &Path, name: &str) -> Reply<PathBuf> {
    let project = copy_project(home, name)?;
    if !git(&project, &["status", "--porcelain"], 256 * 1024)?
        .trim()
        .is_empty()
    {
        return Err("dirty");
    }
    let source = Project {
        root: copy_source(&project.root).ok_or("missing")?,
        ..project.clone()
    };
    checkout(
        &source,
        &["worktree", "remove", project.root.to_str().ok_or("failed")?],
    )?;
    Ok(project.root)
}

fn files(project: &Project) -> Reply<Vec<String>> {
    let tracked = if project.trusted {
        git(
            project,
            &["ls-files", "-co", "--exclude-standard", "-z"],
            2 * 1024 * 1024,
        )
        .ok()
    } else {
        None
    };
    if let Some(raw) = tracked {
        return Ok(raw
            .split('\0')
            .filter(|path| !path.is_empty() && !path.rsplit('/').next().is_some_and(secret))
            .take(MAX_FILES)
            .map(str::to_owned)
            .collect());
    }
    if let Some(remote) = project.remote() {
        return remote.files(MAX_FILES);
    }
    let mut found = Vec::new();
    let mut pending = vec![String::new()];
    while let Some(directory) = pending.pop() {
        for entry in list(&project.root, &directory).unwrap_or_default() {
            if entry.directory {
                pending.push(entry.path);
            } else {
                found.push(entry.path);
            }
            if found.len() >= MAX_FILES {
                return Ok(found);
            }
        }
    }
    Ok(found)
}

pub(crate) fn status(project: &Project) -> Status {
    let Ok(raw) = git(
        project,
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
    let prefix = git(project, &["rev-parse", "--show-prefix"], 4_096).unwrap_or_default();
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

fn diff(project: &Project, target: &str) -> Reply<String> {
    if project.host.is_some() {
        code_remote::valid_file(target)?;
    } else {
        resolve_file(&project.root, target)?;
    }
    let common = [
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--relative",
    ];
    let with = |tail: &[&str]| {
        let arguments: Vec<&str> = common.iter().chain(tail).copied().collect();
        git(project, &arguments, MAX_DIFF)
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
    code.add(root, None, None, &file).map(Some)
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
    path: Option<String>,
) -> Reply<()> {
    allowed(&window)?;
    let current = code.project(&project)?;
    if current.host.is_some() {
        return Err("remote");
    }
    let root = current.root;
    if !root.is_dir() {
        return Err("missing");
    }
    if let Some(path) = path {
        let file = resolve_file(&root, &path)?;
        if !file.exists() {
            return Err("missing");
        }
        return crate::official_web::show_file(&file).map_err(|_| "failed");
    }
    crate::official_web::open_folder(&root).map_err(|_| "failed")
}

#[tauri::command]
pub(crate) async fn desktop_code_mode(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    mode: Mode,
    russian: bool,
) -> Reply<bool> {
    allowed(&window)?;
    let current = code.trusted(&project)?;
    if current.mode == mode {
        return Ok(true);
    }
    if mode == Mode::Full {
        if process_is_elevated()? {
            return Err("elevated");
        }
        let root = current.place();
        let text = if russian {
            format!(
                "Дать агенту полный доступ?\n\n{root}\n\nАгент будет менять файлы и выполнять любые команды без вопросов. Команды работают с правами вашей учётной записи, без изоляции: они могут изменить или удалить файлы и за пределами этой папки, а также выходить в интернет.\n\nРежим действует только для этой папки. Вернуть подтверждения можно в любой момент."
            )
        } else {
            format!(
                "Give the agent full access?\n\n{root}\n\nThe agent will change files and run any command without asking. Commands run with your account permissions, without isolation: they can change or delete files outside this folder and use the internet.\n\nThis applies only to this folder. You can bring confirmations back at any time."
            )
        };
        if !consent(&window, &text, true).await? {
            return Ok(false);
        }
    }
    code.revoke(&project)?;
    let mut state = code.projects.lock().map_err(|_| "failed")?;
    state.known.get_mut(&project).ok_or("missing")?.mode = mode;
    CodeState::persist(&state, &store_path(&window)?)?;
    Ok(true)
}

#[tauri::command]
pub(crate) async fn desktop_code_branches(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
) -> Reply<Vec<Branch>> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || branches(&project)).await
}

#[tauri::command]
pub(crate) async fn desktop_code_switch(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    branch: String,
    create: bool,
) -> Reply<()> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || switch(&project, &branch, create)).await
}

#[tauri::command]
pub(crate) async fn desktop_code_worktree(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    branch: String,
) -> Reply<ProjectView> {
    allowed(&window)?;
    let source = code.trusted(&project)?;
    let home = window.path().home_dir().map_err(|_| "failed")?;
    let base = source.clone();
    let root = blocking(move || worktree(&base, &branch, &home)).await?;
    code.add(
        root,
        source.host.clone(),
        Some(&source),
        &store_path(&window)?,
    )
}

#[tauri::command]
pub(crate) async fn desktop_code_worktrees(window: WebviewWindow) -> Reply<Vec<Copy>> {
    allowed(&window)?;
    let home = copies_home(&window)?;
    blocking(move || Ok(copies(&home))).await
}

#[tauri::command]
pub(crate) async fn desktop_code_worktree_remove(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    name: String,
) -> Reply<()> {
    allowed(&window)?;
    let home = copies_home(&window)?;
    let gone = blocking(move || remove_copy(&home, &name)).await?;
    let mut state = code.projects.lock().map_err(|_| "failed")?;
    let old: Vec<String> = state
        .known
        .iter()
        .filter(|(_, project)| project.host.is_none() && project.root.starts_with(&gone))
        .map(|(id, _)| id.clone())
        .collect();
    state.known.retain(|id, _| !old.contains(id));
    state.order.retain(|id| !old.contains(id));
    CodeState::persist(&state, &store_path(&window)?)
}

#[tauri::command]
pub(crate) fn desktop_code_move(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    order: Vec<String>,
) -> Reply<()> {
    allowed(&window)?;
    let mut state = code.projects.lock().map_err(|_| "failed")?;
    let mut next: Vec<String> = Vec::new();
    for id in order.into_iter().chain(state.order.clone()) {
        if state.known.contains_key(&id) && !next.contains(&id) {
            next.push(id);
        }
    }
    state.order = next;
    CodeState::persist(&state, &store_path(&window)?)
}

#[tauri::command]
pub(crate) async fn desktop_code_files(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
) -> Reply<Vec<String>> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || files(&project)).await
}

#[tauri::command]
pub(crate) fn desktop_code_hosts(window: WebviewWindow) -> Reply<Hosts> {
    allowed(&window)?;
    let home = window.path().home_dir().map_err(|_| "failed")?;
    Ok(code_remote::known_hosts(&home))
}

#[tauri::command]
pub(crate) async fn desktop_code_ssh_config(window: WebviewWindow, usual: bool) -> Reply<Hosts> {
    allowed(&window)?;
    let saved = store_path(&window)?.with_file_name(SSH_FILE);
    if usual {
        if saved.exists() {
            fs::remove_file(&saved).map_err(|_| "failed")?;
        }
        code_remote::use_config(None)?;
    } else if let Some(file) = pick_file(&window).await? {
        if !code_remote::valid_config(&file) {
            return Err("config");
        }
        fs::write(&saved, file.to_str().ok_or("config")?).map_err(|_| "failed")?;
        code_remote::use_config(Some(file))?;
    }
    desktop_code_hosts(window)
}

#[tauri::command]
pub(crate) async fn desktop_code_site(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    open: bool,
) -> Reply<Option<String>> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    let site = blocking(move || {
        Ok(
            git(&project, &["config", "--get", "remote.origin.url"], 4_096)
                .ok()
                .and_then(|address| repository_site(address.trim())),
        )
    })
    .await?;
    if let Some(address) = site.as_deref().filter(|_| open) {
        crate::official_web::open_system_browser(address).map_err(|_| "failed")?;
    }
    Ok(site)
}

#[tauri::command]
pub(crate) async fn desktop_code_folders(
    window: WebviewWindow,
    host: String,
    path: String,
) -> Reply<Folders> {
    allowed(&window)?;
    blocking(move || code_remote::folders(&host, &path)).await
}

#[tauri::command]
pub(crate) async fn desktop_code_connect(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    host: String,
    path: String,
) -> Reply<ProjectView> {
    allowed(&window)?;
    let file = store_path(&window)?;
    code.load(&file)?;
    if !code_remote::valid_host(&host) || !code_remote::valid_root(&path) {
        return Err("invalid");
    }
    let target = host.clone();
    let folder = blocking(move || code_remote::folders(&target, &path)).await?;
    if !code_remote::valid_root(folder.path()) {
        return Err("invalid");
    }
    code.add(PathBuf::from(folder.path()), Some(host), None, &file)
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
    let root = current.place();
    let text = if russian {
        format!(
            "Доверять этой папке?\n\n{root}\n\nGenyxo сможет читать файлы проекта, запускать Git и, согласно выбранному режиму, менять файлы и выполнять команды. По умолчанию каждое действие подтверждаете вы. Команды работают с правами вашей учётной записи, без изоляции. Файлы, которые читает агент, отправляются в Genyxo и выбранной модели."
        )
    } else {
        format!(
            "Trust this folder?\n\n{root}\n\nGenyxo will be able to read project files, run Git and, depending on the mode you choose, change files and run commands. By default you confirm each action. Commands run with your account permissions, without isolation. Files the agent reads are sent to Genyxo and the selected model."
        )
    };
    let accepted = consent(&window, &text, false).await?;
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
    let project = code.trusted(&project)?;
    blocking(move || Ok(status(&project))).await
}

#[tauri::command]
pub(crate) async fn desktop_code_diff(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
) -> Reply<String> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || diff(&project, &path)).await
}

#[tauri::command]
pub(crate) async fn desktop_code_list(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
) -> Reply<Vec<Entry>> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || match project.remote() {
        Some(remote) => remote.list(&path),
        None => list(&project.root, &path),
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_code_read(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    path: String,
) -> Reply<Document> {
    allowed(&window)?;
    let project = code.trusted(&project)?;
    blocking(move || {
        if let Some(remote) = project.remote() {
            let (content, digest) = remote.read(&path)?;
            return Ok(Document {
                path,
                content,
                digest,
            });
        }
        let root = project.root;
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
    let project = code.trusted(&project)?;
    blocking(move || match project.remote() {
        Some(remote) => remote.search(&query),
        None => search(&project.root, &query),
    })
    .await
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
    let project = code.trusted(&project)?;
    blocking(move || match project.remote() {
        Some(remote) => remote.write(&path, &content, expected.as_deref()),
        None => write(&project.root, &path, &content, expected.as_deref()),
    })
    .await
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
    let project = code.trusted(&project)?;
    blocking(move || match project.remote() {
        Some(remote) => remote.remove(&path, &expected),
        None => remove(&project.root, &path, &expected),
    })
    .await
}

pub(crate) fn valid_command(line: &str) -> Reply<()> {
    if line.trim().is_empty() || line.len() > MAX_COMMAND || line.chars().any(char::is_control) {
        Err("invalid")
    } else {
        Ok(())
    }
}

pub(crate) fn background(project: &Project, line: &str) -> Reply<Command> {
    valid_command(line)?;
    match project.remote() {
        Some(remote) => remote.job(line),
        None => shell(&project.root, line),
    }
}

pub(crate) async fn permission(
    window: &WebviewWindow,
    code: &CodeState,
    id: &str,
    line: Option<&str>,
    russian: bool,
) -> Reply<()> {
    let project = code.trusted(id)?;
    if code.permitted(id, &project)? {
        return Ok(());
    }
    let root = project.place();
    let first = line.map_or_else(String::new, |line| {
        if russian {
            format!("Сейчас выполнится:\n{line}\n\n")
        } else {
            format!("This will run now:\n{line}\n\n")
        }
    });
    let text = if russian {
        format!(
            "Разрешить команды в этой папке?\n\n{root}\n\n{first}Разрешение действует, пока открыт Genyxo: для терминала и для команд, которые вы подтверждаете в чате или с подключённого телефона. Команды работают с правами вашей учётной записи, без изоляции."
        )
    } else {
        format!(
            "Allow commands in this folder?\n\n{root}\n\n{first}This lasts until you close Genyxo. It covers the terminal and the commands you approve in the chat or on a linked phone. Commands run with your account permissions, without isolation."
        )
    };
    if !consent(window, &text, true).await? {
        return Err("refused");
    }
    code.permit(id)
}

#[tauri::command]
pub(crate) async fn desktop_code_permit(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    russian: bool,
) -> Reply<()> {
    allowed(&window)?;
    if process_is_elevated()? {
        return Err("elevated");
    }
    permission(&window, &code, &project, None, russian).await
}

#[tauri::command]
pub(crate) async fn desktop_code_run(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    run: String,
    command: String,
    russian: bool,
) -> Reply<Finished> {
    allowed(&window)?;
    if process_is_elevated()? {
        return Err("elevated");
    }
    valid_command(&command)?;
    permission(&window, &code, &project, Some(&command), russian).await?;
    let project = code.trusted(&project)?;
    let running = code.running.clone();
    blocking(move || {
        let started = |pid| {
            if let Ok(mut running) = running.lock() {
                running.insert(run.clone(), pid);
            }
        };
        let result = match project.remote() {
            Some(remote) => valid_command(&command).and_then(|()| remote.run(&command, started)),
            None => shell(&project.root, &command)
                .and_then(|command| execute(command, RUN_LIMIT, MAX_OUTPUT, started)),
        };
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
        self.tasks.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_windows_auth::random;

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let root =
                crate::os::files::scratch().join(format!("genyxo-code-{}", random().unwrap()));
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
    fn a_repository_page_opens_only_on_known_sites() {
        for (address, site) in [
            ("https://github.com/me/app.git", "https://github.com/me/app"),
            (
                "https://user:pass@github.com/me/app",
                "https://github.com/me/app",
            ),
            ("git@github.com:me/app.git", "https://github.com/me/app"),
            (
                "ssh://git@gitlab.com/team/sub/app",
                "https://gitlab.com/team/sub/app",
            ),
        ] {
            assert_eq!(repository_site(address).as_deref(), Some(site));
        }
        for bad in [
            "",
            "file:///C:/x",
            "C:/work/app",
            "https://evil.com/me/app",
            "https://github.com.evil.com/me/app",
            "git@github.com:me/../app",
            "git@github.com:me/app?x=1",
            "https://github.com/me",
        ] {
            assert_eq!(repository_site(bad), None, "{bad}");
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

    #[cfg(windows)]
    const HELLO: &str = "echo \"привет\" & exit 3";
    #[cfg(windows)]
    const EXACT: &str = "echo \"a&b|c\" 100%! x^&y 日本€ & echo next>made.txt & exit 4";
    #[cfg(windows)]
    const SLOW: &str = "ping -n 30 127.0.0.1";
    #[cfg(not(windows))]
    const HELLO: &str = "echo привет; exit 3";
    #[cfg(not(windows))]
    const EXACT: &str = "echo '\"a&b|c\" 100%! x&y 日本€'; echo next>made.txt; exit 4";
    #[cfg(not(windows))]
    const SLOW: &str = "sleep 30";

    #[test]
    fn command_reports_exit_code_output_and_timeout() {
        let root = Fixture::new();
        let run = |line: &str, limit| {
            execute(shell(&root.0, line).unwrap(), limit, 1_024, |_| ()).unwrap()
        };
        let ok = run(HELLO, Duration::from_secs(10));
        assert_eq!(ok.exit_code, Some(3));
        assert!(ok.output.contains("привет"));
        let exact = run(EXACT, Duration::from_secs(10));
        assert_eq!(exact.exit_code, Some(4));
        assert_eq!(exact.output.trim(), "\"a&b|c\" 100%! x&y 日本€");
        assert_eq!(
            fs::read_to_string(root.0.join("made.txt")).unwrap().trim(),
            "next"
        );
        assert_eq!(console_text("путь\n".as_bytes()), "путь\n");
        let slow = run(SLOW, Duration::from_millis(400));
        assert!(slow.timed_out);
        assert!(shell(&root.0, "a\nb").is_err());
    }

    #[test]
    fn a_file_reached_through_a_link_is_not_written() {
        let root = Fixture::new();
        let outside = Fixture::new();
        let own = fs::File::open(root.0.join("src/sum.ts")).unwrap();
        let other = fs::File::open(outside.0.join("src/sum.ts")).unwrap();
        assert!(inside(&root.0, &own));
        assert!(!inside(&root.0, &other));
        assert_eq!(write(&root.0, "gone.ts", "x", Some("0")), Err("changed"));
        assert!(!root.0.join("gone.ts").exists());
    }

    #[test]
    fn commands_need_a_permission_that_the_program_gave() {
        let root = Fixture::new();
        let code = CodeState::default();
        let mut project = local(&root.0);
        for mode in [Mode::Ask, Mode::Edits] {
            project.mode = mode;
            assert_eq!(code.permitted("a", &project), Ok(false));
        }
        code.permit("a").unwrap();
        assert_eq!(code.permitted("a", &project), Ok(true));
        assert_eq!(code.permitted("b", &project), Ok(false));
        code.revoke("a").unwrap();
        assert_eq!(code.permitted("a", &project), Ok(false));
        project.mode = Mode::Full;
        assert_eq!(code.permitted("a", &project), Ok(true));
    }

    #[test]
    fn switching_a_branch_runs_no_program_from_the_folder() {
        let root = Fixture::new();
        let project = repository(&root);
        let hook = root.0.join(".git/hooks/post-checkout");
        fs::create_dir_all(hook.parent().unwrap()).unwrap();
        fs::write(&hook, "#!/bin/sh\necho ran > ran.txt\n").unwrap();
        #[cfg(unix)]
        fs::set_permissions(&hook, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        switch(&project, "quiet", true).unwrap();
        assert!(!root.0.join("ran.txt").exists());
        git(
            &project,
            &["config", "filter.lfs.smudge", "git-lfs smudge -- %f"],
            64,
        )
        .unwrap();
        switch(&project, "large", true).unwrap();
        git(&project, &["config", "filter.odd.smudge", "sh run.sh"], 64).unwrap();
        assert_eq!(switch(&project, "odd", true), Err("filters"));
    }

    #[test]
    fn untrusted_project_cannot_run_git_write_or_execute() {
        let root = Fixture::new();
        let code = CodeState::default();
        let file = root.0.join("store.json");
        let project = code.add(root.0.clone(), None, None, &file).unwrap();
        assert!(code.project(&project.id).is_ok());
        assert!(matches!(code.trusted(&project.id), Err("untrusted")));
        assert!(matches!(code.project("other"), Err("missing")));
        let again = CodeState::default();
        again.load(&file).unwrap();
        assert_eq!(again.projects.lock().unwrap().order, [project.id]);
    }
    fn local(root: &Path) -> Project {
        Project {
            root: root.to_path_buf(),
            trusted: true,
            mode: Mode::Ask,
            host: None,
        }
    }

    fn repository(root: &Fixture) -> Project {
        let project = local(&root.0);
        for arguments in [
            &["init", "-b", "main"][..],
            &["add", "src"],
            &[
                "-c",
                "user.name=qa",
                "-c",
                "user.email=qa@example.test",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-m",
                "one",
            ],
        ] {
            assert!(git(&project, arguments, 65_536).is_ok(), "{arguments:?}");
        }
        project
    }

    #[test]
    fn old_folder_list_keeps_trust_and_new_modes_survive_a_restart() {
        let root = Fixture::new();
        let file = root.0.join("store.json");
        let path = root.0.to_string_lossy().into_owned();
        fs::write(&file, serde_json::to_vec(&[(&path, true)]).unwrap()).unwrap();
        let code = CodeState::default();
        code.load(&file).unwrap();
        let id = project_id(&root.0, None);
        assert_eq!(code.trusted(&id).unwrap().mode, Mode::Ask);
        {
            let mut state = code.projects.lock().unwrap();
            state.known.get_mut(&id).unwrap().mode = Mode::Full;
            CodeState::persist(&state, &file).unwrap();
        }
        let again = CodeState::default();
        again.load(&file).unwrap();
        let source = again.trusted(&id).unwrap();
        assert_eq!(source.mode, Mode::Full);
        let copy = again
            .add(root.0.join("src"), None, Some(&source), &file)
            .unwrap();
        assert!(copy.trusted);
        assert_eq!(copy.mode, Mode::Ask);
        let remote = again
            .add(PathBuf::from("/srv/app"), Some("dev".into()), None, &file)
            .unwrap();
        assert!(!remote.trusted);
        assert!(again.project(&remote.id).is_ok());
        again
            .projects
            .lock()
            .unwrap()
            .known
            .get_mut(&remote.id)
            .unwrap()
            .trusted = true;
        assert!(matches!(again.trusted_local(&remote.id), Err("remote")));
    }

    #[test]
    fn branches_switch_safely_and_worktrees_leave_the_checkout_alone() {
        let root = Fixture::new();
        let project = repository(&root);
        switch(&project, "feature/one", true).unwrap();
        assert_eq!(switch(&project, "main", true), Err("exists"));
        for bad in ["", "-f", "a..b", "a b", "@{-1}"] {
            assert_eq!(switch(&project, bad, false), Err("invalid"), "{bad}");
        }
        fs::write(root.0.join("src/sum.ts"), "two").unwrap();
        git(
            &project,
            &[
                "-c",
                "user.name=qa",
                "-c",
                "user.email=qa@example.test",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-am",
                "two",
            ],
            65_536,
        )
        .unwrap();
        fs::write(root.0.join("src/sum.ts"), "unsaved").unwrap();
        assert_eq!(switch(&project, "main", false), Err("dirty"));
        assert_eq!(
            fs::read_to_string(root.0.join("src/sum.ts")).unwrap(),
            "unsaved"
        );
        let home = root.0.join("home");
        let copy = worktree(&project, "fix/two", &home).unwrap();
        assert!(copy.starts_with(home.join(".genyxo").join("worktrees")));
        assert_eq!(fs::read_to_string(copy.join("src/sum.ts")).unwrap(), "two");
        assert_eq!(switch(&project, "fix/two", false), Err("busy"));
        let found = branches(&project).unwrap();
        assert_eq!(found.len(), 3);
        assert!(
            found
                .iter()
                .any(|item| item.name == "feature/one" && item.current)
        );
        assert!(
            found
                .iter()
                .any(|item| item.name == "fix/two" && item.worktree.is_some())
        );
        assert!(
            files(&project)
                .unwrap()
                .iter()
                .any(|path| path == "src/sum.ts")
        );
        assert!(files(&project).unwrap().iter().all(|path| path != ".env"));
    }
}
