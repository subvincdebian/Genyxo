use crate::{
    code_workspace::{CodeState, Reply, allowed, blocking, permission, terminate},
    desktop_prefs::STAYS_OPEN,
    menu_terminal::process_is_elevated,
    menu_window::trusted_owner,
    os::{
        dialogs::warn,
        terminal::{self, Opened, Screen, parents},
    },
};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::Path,
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    thread,
};
use tauri::{
    AppHandle, Manager, State, WebviewWindow, Window, WindowEvent,
    ipc::{Channel, InvokeResponseBody},
};

const MAX_TERMINALS: usize = 12;
const MAX_INPUT: usize = 256 * 1024;
const MAX_UNREAD: usize = 512 * 1024;

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Open,
    Draining,
    Dropped,
}

struct Flow {
    state: Mutex<(usize, Stage)>,
    changed: Condvar,
}

impl Flow {
    fn new() -> Self {
        Self {
            state: Mutex::new((0, Stage::Open)),
            changed: Condvar::new(),
        }
    }

    fn admit(&self, size: usize) -> bool {
        let Ok(state) = self.state.lock() else {
            return false;
        };
        let Ok(mut state) = self.changed.wait_while(state, |(unread, stage)| {
            *stage == Stage::Open && *unread >= MAX_UNREAD
        }) else {
            return false;
        };
        state.0 = state.0.saturating_add(size);
        state.1 != Stage::Dropped
    }

    fn acknowledge(&self, size: usize) {
        if let Ok(mut state) = self.state.lock() {
            state.0 = state.0.saturating_sub(size);
        }
        self.changed.notify_all();
    }

    fn advance(&self, stage: Stage) {
        if let Ok(mut state) = self.state.lock()
            && state.1 != Stage::Dropped
        {
            state.1 = stage;
        }
        self.changed.notify_all();
    }

    fn dropped(&self) -> bool {
        self.state
            .lock()
            .is_ok_and(|state| state.1 == Stage::Dropped)
    }
}

struct Session {
    window: String,
    russian: bool,
    pid: u32,
    input: mpsc::Sender<Vec<u8>>,
    screen: Arc<Screen>,
    flow: Arc<Flow>,
}

enum Event {
    Output(Vec<u8>),
    Ended(u32),
}

#[derive(Clone, Default)]
pub(crate) struct Terminals {
    sessions: Arc<Mutex<HashMap<String, Session>>>,
    next: Arc<AtomicU64>,
    asking: Arc<AtomicBool>,
}

impl Terminals {
    fn start(
        &self,
        window: &str,
        russian: bool,
        root: &Path,
        dimensions: (u16, u16),
        emit: impl Fn(Event) + Send + 'static,
    ) -> Reply<String> {
        if !root.is_dir() {
            return Err("missing");
        }
        let flow = Arc::new(Flow::new());
        let id = self.next.fetch_add(1, Ordering::Relaxed).to_string();
        let (input, typed) = mpsc::channel::<Vec<u8>>();
        let (shell, mut keyboard, mut display) = {
            let mut sessions = self.sessions.lock().map_err(|_| "failed")?;
            if sessions.len() >= MAX_TERMINALS {
                return Err("limit");
            }
            let Opened {
                screen,
                shell,
                pid,
                keyboard,
                display,
            } = terminal::open(root, dimensions)?;
            sessions.insert(
                id.clone(),
                Session {
                    window: window.to_owned(),
                    russian,
                    pid,
                    input,
                    screen: Arc::new(screen),
                    flow: flow.clone(),
                },
            );
            (shell, keyboard, display)
        };
        thread::spawn(move || {
            while let Ok(data) = typed.recv() {
                if keyboard.write_all(&data).is_err() {
                    break;
                }
            }
        });
        let (events, received) = mpsc::channel();
        let output = events.clone();
        let reading = flow.clone();
        let reader = thread::spawn(move || {
            let mut part = vec![0; 32 * 1024];
            while let Ok(length) = display.read(&mut part) {
                if length == 0 {
                    break;
                }
                if reading.admit(length) {
                    let _ = output.send(Event::Output(part[..length].to_vec()));
                }
            }
        });
        thread::spawn(move || received.into_iter().for_each(emit));
        let sessions = self.sessions.clone();
        let ended = id.clone();
        thread::spawn(move || {
            let code = shell.wait();
            flow.advance(Stage::Draining);
            let session = sessions
                .lock()
                .ok()
                .and_then(|mut sessions| sessions.remove(&ended));
            drop(session);
            let _ = reader.join();
            let _ = events.send(Event::Ended(code));
        });
        Ok(id)
    }

    fn with<T>(&self, window: &str, id: &str, act: impl FnOnce(&Session) -> T) -> Reply<T> {
        self.sessions
            .lock()
            .map_err(|_| "failed")?
            .get(id)
            .filter(|session| session.window == window)
            .map(act)
            .ok_or("missing")
    }

    fn close(&self, matches: impl Fn(&str, &Session) -> bool) {
        let pids: Vec<u32> = self
            .sessions
            .lock()
            .map(|sessions| {
                sessions
                    .iter()
                    .filter(|(id, session)| matches(id, session))
                    .map(|(_, session)| {
                        session.flow.advance(Stage::Dropped);
                        session.pid
                    })
                    .collect()
            })
            .unwrap_or_default();
        pids.into_iter().for_each(terminate);
    }

    fn busy(&self, matches: impl Fn(&str, &Session) -> bool) -> Option<bool> {
        let open: Vec<(u32, bool)> = self
            .sessions
            .lock()
            .ok()?
            .iter()
            .filter(|(id, session)| matches(id, session) && !session.flow.dropped())
            .map(|(_, session)| (session.pid, session.russian))
            .collect();
        if open.is_empty() {
            return None;
        }
        let parents = parents();
        open.into_iter()
            .find(|(pid, _)| parents.contains(pid))
            .map(|(_, russian)| russian)
    }

    pub(crate) fn close_all(&self) {
        self.close(|_, _| true);
    }
}

#[cfg(target_os = "macos")]
pub(crate) fn quit(app: &AppHandle) {
    let Some(terminals) = app.try_state::<Terminals>() else {
        app.exit(0);
        return;
    };
    let terminals = terminals.inner().clone();
    if terminals.asking.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        let agreed = terminals.busy(|_, _| true).is_none_or(|russian| {
            let text = if russian {
                "В терминале ещё работает программа. Закрыть Genyxo и завершить её?"
            } else {
                "A program is still running in the terminal. Quit Genyxo and stop it?"
            };
            crate::desktop_prefs::show_main(&app);
            app.get_webview_window("main")
                .is_none_or(|window| crate::os::dialogs::ask(&window, text, true))
        });
        terminals.asking.store(false, Ordering::Release);
        if agreed {
            app.exit(0);
        }
    });
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn quit(app: &AppHandle) {
    app.exit(0);
}

pub(crate) fn on_window_event(window: &Window, event: &WindowEvent) {
    let Some(terminals) = window.try_state::<Terminals>() else {
        return;
    };
    let terminals = terminals.inner().clone();
    let label = window.label().to_owned();
    match event {
        WindowEvent::Destroyed => {
            thread::spawn(move || terminals.close(|_, session| session.window == label));
        }
        WindowEvent::CloseRequested { api, .. } => {
            if STAYS_OPEN && label == "main" {
                return;
            }
            let Some(russian) = terminals.busy(|_, session| session.window == label) else {
                return;
            };
            api.prevent_close();
            if terminals.asking.swap(true, Ordering::AcqRel) {
                return;
            }
            let window = window.clone();
            thread::spawn(move || {
                let text = if russian {
                    "В терминале ещё работает программа. Закрыть окно и завершить её?"
                } else {
                    "A program is still running in the terminal. Close the window and stop it?"
                };
                let agreed = warn(&window, text);
                terminals.asking.store(false, Ordering::Release);
                if agreed {
                    terminals.close(|_, session| session.window == label);
                    let _ = window.close();
                }
            });
        }
        _ => {}
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn desktop_code_terminal_open(
    window: WebviewWindow,
    code: State<'_, CodeState>,
    terminals: State<'_, Terminals>,
    project: String,
    columns: u16,
    rows: u16,
    russian: bool,
    output: Channel<InvokeResponseBody>,
) -> Reply<String> {
    allowed(&window)?;
    trusted_owner(&window)?;
    if process_is_elevated()? {
        return Err("elevated");
    }
    let root = code.trusted_local(&project)?.root;
    permission(&window, &code, &project, None, russian).await?;
    let terminals = terminals.inner().clone();
    let label = window.label().to_owned();
    blocking(move || {
        terminals.start(&label, russian, &root, (columns, rows), move |event| {
            let _ = output.send(match event {
                Event::Output(bytes) => InvokeResponseBody::Raw(bytes),
                Event::Ended(code) => InvokeResponseBody::Json(code.to_string()),
            });
        })
    })
    .await
}

#[tauri::command]
pub(crate) fn desktop_code_terminal_write(
    window: WebviewWindow,
    terminals: State<'_, Terminals>,
    terminal: String,
    data: String,
) -> Reply<()> {
    allowed(&window)?;
    if data.len() > MAX_INPUT {
        return Err("large");
    }
    terminals.with(window.label(), &terminal, |session| {
        session.input.send(data.into_bytes()).map_err(|_| "missing")
    })?
}

#[tauri::command]
pub(crate) fn desktop_code_terminal_resize(
    window: WebviewWindow,
    terminals: State<'_, Terminals>,
    terminal: String,
    columns: u16,
    rows: u16,
) -> Reply<()> {
    allowed(&window)?;
    let screen = terminals.with(window.label(), &terminal, |session| session.screen.clone())?;
    screen.resize((columns, rows))
}

#[tauri::command]
pub(crate) fn desktop_code_terminal_ack(
    window: WebviewWindow,
    terminals: State<'_, Terminals>,
    terminal: String,
    size: usize,
) -> Reply<()> {
    allowed(&window)?;
    terminals.with(window.label(), &terminal, |session| {
        session.flow.acknowledge(size);
    })
}

#[tauri::command]
pub(crate) async fn desktop_code_terminal_busy(
    window: WebviewWindow,
    terminals: State<'_, Terminals>,
    terminal: Option<String>,
) -> Reply<bool> {
    allowed(&window)?;
    let terminals = terminals.inner().clone();
    let label = window.label().to_owned();
    blocking(move || {
        Ok(terminals
            .busy(|id, session| match &terminal {
                Some(terminal) => session.window == label && id == terminal,
                None => true,
            })
            .is_some())
    })
    .await
}

#[tauri::command]
pub(crate) async fn desktop_code_terminal_close(
    window: WebviewWindow,
    terminals: State<'_, Terminals>,
    terminal: Option<String>,
) -> Reply<()> {
    allowed(&window)?;
    let terminals = terminals.inner().clone();
    let label = window.label().to_owned();
    blocking(move || {
        terminals.close(|id, session| {
            session.window == label && terminal.as_ref().is_none_or(|terminal| id == terminal)
        });
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[cfg(windows)]
    const CALCULATE: &str = "'при' + 'вет' + (6*7)";
    #[cfg(windows)]
    const WAIT: &str = "'on' + 'line'; ping -n 30 127.0.0.1 | Out-Null";
    #[cfg(windows)]
    const FLOOD: &str = "while(1){'x'*90}";
    #[cfg(windows)]
    const PROMPT: &str = "PS ";
    #[cfg(not(windows))]
    const CALCULATE: &str = "echo при''вет$((6*7))";
    #[cfg(not(windows))]
    const WAIT: &str = "echo on''line; sleep 30";
    #[cfg(not(windows))]
    const FLOOD: &str = "yes xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    #[cfg(not(windows))]
    const PROMPT: &str = "^C";

    fn until(received: &mpsc::Receiver<Event>, flow: &Terminals, id: &str, needle: &str) -> String {
        let deadline = Instant::now() + Duration::from_secs(30);
        let mut text = String::new();
        while !text.contains(needle) {
            let left = deadline.saturating_duration_since(Instant::now());
            match received.recv_timeout(left) {
                Ok(Event::Output(bytes)) => {
                    let _ = flow.with("main", id, |session| session.flow.acknowledge(bytes.len()));
                    text.push_str(&String::from_utf8_lossy(&bytes));
                }
                Ok(Event::Ended(code)) => panic!("ended with {code}: {text}"),
                Err(_) => panic!("no {needle} in {text}"),
            }
        }
        text
    }

    fn ended(received: &mpsc::Receiver<Event>) -> u32 {
        loop {
            match received.recv_timeout(Duration::from_secs(30)) {
                Ok(Event::Ended(code)) => return code,
                Ok(Event::Output(_)) => {}
                Err(_) => panic!("the shell did not end"),
            }
        }
    }

    fn open(terminals: &Terminals) -> (String, mpsc::Receiver<Event>) {
        let (sender, received) = mpsc::channel();
        let id = terminals
            .start(
                "main",
                true,
                &crate::os::files::scratch(),
                (100, 30),
                move |event| {
                    let _ = sender.send(event);
                },
            )
            .unwrap();
        (id, received)
    }

    fn type_line(terminals: &Terminals, id: &str, line: &str) {
        terminals
            .with("main", id, |session| {
                session.input.send(format!("{line}\r").into_bytes())
            })
            .unwrap()
            .unwrap();
    }

    #[test]
    fn a_shell_answers_reports_running_programs_and_its_exit_code() {
        let terminals = Terminals::default();
        let (id, received) = open(&terminals);
        type_line(&terminals, &id, CALCULATE);
        until(&received, &terminals, &id, "привет42");
        assert!(terminals.busy(|_, _| true).is_none());
        assert!(terminals.with("code-window", &id, |_| ()).is_err());
        type_line(&terminals, &id, WAIT);
        until(&received, &terminals, &id, "online");
        let deadline = Instant::now() + Duration::from_secs(10);
        while terminals.busy(|_, _| true).is_none() {
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(50));
        }
        let interrupted = Instant::now();
        terminals
            .with("main", &id, |session| session.input.send(vec![3]))
            .unwrap()
            .unwrap();
        until(&received, &terminals, &id, PROMPT);
        type_line(&terminals, &id, "exit 7");
        assert_eq!(ended(&received), 7);
        assert!(interrupted.elapsed() < Duration::from_secs(15));
        assert!(terminals.with("main", &id, |_| ()).is_err());
    }

    #[test]
    fn closing_ends_the_shell_even_while_output_is_unread() {
        let terminals = Terminals::default();
        let (id, received) = open(&terminals);
        type_line(&terminals, &id, FLOOD);
        let deadline = Instant::now() + Duration::from_secs(30);
        while terminals
            .with("main", &id, |session| {
                session.flow.state.lock().unwrap().0 < MAX_UNREAD
            })
            .unwrap()
        {
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(50));
        }
        terminals.close(|_, session| session.window == "main");
        ended(&received);
        assert!(terminals.sessions.lock().unwrap().is_empty());
    }
}
