use crate::{
    code_workspace::{
        CodeState, Reply, allowed, background, blocking, console_text, permission, terminate,
        valid_command,
    },
    menu_terminal::process_is_elevated,
    os::process::quiet,
};
use serde::Serialize;
use std::{
    collections::VecDeque,
    io::Read,
    process::{Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{State, WebviewWindow};

const MAX_RUNNING: usize = 8;
const MAX_KEPT: usize = 60;
const MAX_TITLE: usize = 80;
const MAX_LOG: usize = 256 * 1024;

struct Ending {
    at: u64,
    code: Option<i32>,
}

struct Task {
    id: u32,
    project: String,
    title: String,
    command: String,
    started: u64,
    pid: u32,
    stopped: AtomicBool,
    log: Mutex<VecDeque<u8>>,
    ending: Mutex<Option<Ending>>,
}

#[derive(Default)]
struct Board {
    last: u32,
    tasks: Vec<Arc<Task>>,
}

#[derive(Clone, Default)]
pub(crate) struct Tasks(Arc<Mutex<Board>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TaskView {
    id: u32,
    project: String,
    title: String,
    command: String,
    started_at: u64,
    finished_at: Option<u64>,
    exit_code: Option<i32>,
    stopped: bool,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis() as u64)
}

impl Task {
    fn running(&self) -> bool {
        self.ending.lock().is_ok_and(|ending| ending.is_none())
    }

    fn view(&self) -> TaskView {
        let ending = self.ending.lock().ok();
        let ending = ending.as_ref().and_then(|ending| ending.as_ref());
        TaskView {
            id: self.id,
            project: self.project.clone(),
            title: self.title.clone(),
            command: self.command.clone(),
            started_at: self.started,
            finished_at: ending.map(|ending| ending.at),
            exit_code: ending.and_then(|ending| ending.code),
            stopped: self.stopped.load(Ordering::Relaxed),
        }
    }
}

fn follow(task: Arc<Task>, mut source: impl Read + Send + 'static) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut part = [0; 8_192];
        while let Ok(size) = source.read(&mut part) {
            if size == 0 {
                break;
            }
            if let Ok(mut log) = task.log.lock() {
                log.extend(&part[..size]);
                let extra = log.len().saturating_sub(MAX_LOG);
                log.drain(..extra);
            }
        }
    })
}

impl Tasks {
    fn start(
        &self,
        project: &str,
        title: &str,
        line: &str,
        mut command: Command,
    ) -> Reply<TaskView> {
        let mut board = self.0.lock().map_err(|_| "failed")?;
        if board.tasks.iter().filter(|task| task.running()).count() >= MAX_RUNNING {
            return Err("tasks");
        }
        let mut child = quiet(&mut command)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|_| "failed")?;
        board.last += 1;
        let task = Arc::new(Task {
            id: board.last,
            project: project.to_owned(),
            title: title
                .chars()
                .filter(|symbol| !symbol.is_control())
                .take(MAX_TITLE)
                .collect(),
            command: line.to_owned(),
            started: now(),
            pid: child.id(),
            stopped: AtomicBool::new(false),
            log: Mutex::default(),
            ending: Mutex::default(),
        });
        while board.tasks.len() >= MAX_KEPT {
            let Some(old) = board.tasks.iter().position(|task| !task.running()) else {
                break;
            };
            board.tasks.remove(old);
        }
        board.tasks.push(task.clone());
        drop(board);
        let readers = [
            child
                .stdout
                .take()
                .map(|source| follow(task.clone(), source)),
            child
                .stderr
                .take()
                .map(|source| follow(task.clone(), source)),
        ];
        let view = task.view();
        std::thread::spawn(move || {
            let held = child.stdin.take();
            let code = child.wait().ok().and_then(|status| status.code());
            drop(held);
            let deadline = now() + 2_000;
            while now() < deadline && readers.iter().flatten().any(|reader| !reader.is_finished()) {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            if let Ok(mut ending) = task.ending.lock() {
                *ending = Some(Ending { at: now(), code });
            }
        });
        Ok(view)
    }

    fn list(&self) -> Reply<Vec<TaskView>> {
        Ok(self
            .0
            .lock()
            .map_err(|_| "failed")?
            .tasks
            .iter()
            .rev()
            .map(|task| task.view())
            .collect())
    }

    fn find(&self, project: &str, id: u32) -> Reply<Arc<Task>> {
        self.0
            .lock()
            .map_err(|_| "failed")?
            .tasks
            .iter()
            .find(|task| task.id == id && task.project == project)
            .cloned()
            .ok_or("missing")
    }

    fn output(&self, project: &str, id: u32) -> Reply<String> {
        let task = self.find(project, id)?;
        let raw: Vec<u8> = task
            .log
            .lock()
            .map_err(|_| "failed")?
            .iter()
            .copied()
            .collect();
        Ok(console_text(&raw))
    }

    fn stop(&self, project: &str, id: u32) -> Reply<()> {
        let task = self.find(project, id)?;
        if task.running() {
            task.stopped.store(true, Ordering::Relaxed);
            terminate(task.pid);
        }
        Ok(())
    }

    fn clear(&self) -> Reply<()> {
        self.0
            .lock()
            .map_err(|_| "failed")?
            .tasks
            .retain(|task| task.running());
        Ok(())
    }

    pub(crate) fn close(&self) {
        let tasks: Vec<Arc<Task>> = self
            .0
            .lock()
            .map(|board| board.tasks.clone())
            .unwrap_or_default();
        tasks
            .iter()
            .filter(|task| task.running())
            .for_each(|task| terminate(task.pid));
    }
}

#[tauri::command]
pub(crate) async fn desktop_code_task_start(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    command: String,
    title: String,
    russian: bool,
) -> Reply<TaskView> {
    allowed(&window)?;
    if process_is_elevated()? {
        return Err("elevated");
    }
    valid_command(&command)?;
    permission(&window, &code, &project, Some(&command), russian).await?;
    let current = code.trusted(&project)?;
    let tasks = code.tasks.clone();
    blocking(move || tasks.start(&project, &title, &command, background(&current, &command)?)).await
}

#[tauri::command]
pub(crate) fn desktop_code_tasks(
    window: WebviewWindow,
    code: State<'_, CodeState>,
) -> Reply<Vec<TaskView>> {
    allowed(&window)?;
    code.tasks.list()
}

#[tauri::command]
pub(crate) fn desktop_code_task_output(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    task: u32,
) -> Reply<String> {
    allowed(&window)?;
    code.tasks.output(&project, task)
}

#[tauri::command]
pub(crate) async fn desktop_code_task_stop(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    project: String,
    task: u32,
) -> Reply<()> {
    allowed(&window)?;
    let tasks = code.tasks.clone();
    blocking(move || tasks.stop(&project, task)).await
}

#[tauri::command]
pub(crate) fn desktop_code_tasks_clear(
    window: WebviewWindow,
    code: State<'_, CodeState>,
) -> Reply<()> {
    allowed(&window)?;
    code.tasks.clear()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::code_workspace::shell;
    use std::time::Duration;

    #[cfg(windows)]
    const READY: &str = "echo ready & exit /b 3";
    #[cfg(windows)]
    const LONG: &str = "ping -n 60 127.0.0.1";
    #[cfg(not(windows))]
    const READY: &str = "echo ready; exit 3";
    #[cfg(not(windows))]
    const LONG: &str = "echo began; sleep 60";

    fn until(check: impl Fn() -> bool) {
        for _ in 0..500 {
            if check() {
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("the task did not get there in time");
    }

    #[test]
    fn a_background_command_reports_output_ending_and_stops_on_request() {
        let tasks = Tasks::default();
        let start = |line: &str| {
            tasks
                .start(
                    "one",
                    "Test",
                    line,
                    shell(&crate::os::files::scratch(), line).unwrap(),
                )
                .unwrap()
        };
        let quick = start(READY);
        let long = start(LONG);
        assert_eq!((quick.id, long.id), (1, 2));
        until(|| !tasks.find("one", 1).unwrap().running());
        assert!(tasks.output("one", 1).unwrap().contains("ready"));
        assert_eq!(tasks.find("one", 1).unwrap().view().exit_code, Some(3));
        assert_eq!(tasks.output("two", 1).err(), Some("missing"));
        assert_eq!(tasks.stop("two", 2).err(), Some("missing"));
        until(|| !tasks.output("one", 2).unwrap().is_empty());
        tasks.stop("one", 2).unwrap();
        until(|| !tasks.find("one", 2).unwrap().running());
        assert!(tasks.find("one", 2).unwrap().view().stopped);
        tasks.clear().unwrap();
        assert!(tasks.list().unwrap().is_empty());
        assert_eq!(start("echo again").id, 3);
    }

    #[test]
    fn too_many_background_commands_are_refused() {
        let tasks = Tasks::default();
        let line = LONG;
        let start = || {
            tasks.start(
                "one",
                "Test",
                line,
                shell(&crate::os::files::scratch(), line).unwrap(),
            )
        };
        for _ in 0..MAX_RUNNING {
            start().unwrap();
        }
        assert_eq!(start().err(), Some("tasks"));
        tasks.close();
        until(|| {
            tasks
                .list()
                .unwrap()
                .iter()
                .all(|task| task.finished_at.is_some())
        });
    }
}
