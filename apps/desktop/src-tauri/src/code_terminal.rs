use crate::{
    code_workspace::{CodeState, Reply, allowed, blocking, system_tool, terminate},
    menu_terminal::process_is_elevated,
    menu_window::trusted_owner,
};
use std::{
    collections::HashMap,
    ffi::c_void,
    io::{Read, Write},
    os::windows::io::AsRawHandle,
    path::Path,
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc,
    },
    thread,
};
use tauri::{
    Manager, State, WebviewWindow, Window, WindowEvent,
    ipc::{Channel, InvokeResponseBody},
};
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE, HWND},
        System::{
            Console::{
                COORD, ClosePseudoConsole, CreatePseudoConsole, HPCON, ResizePseudoConsole,
                SetConsoleCtrlHandler,
            },
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
                TH32CS_SNAPPROCESS,
            },
            Threading::{
                CreateProcessW, DeleteProcThreadAttributeList, EXTENDED_STARTUPINFO_PRESENT,
                GetExitCodeProcess, INFINITE, InitializeProcThreadAttributeList,
                LPPROC_THREAD_ATTRIBUTE_LIST, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE,
                PROCESS_INFORMATION, STARTF_USESTDHANDLES, STARTUPINFOEXW,
                UpdateProcThreadAttribute, WaitForSingleObject,
            },
        },
        UI::WindowsAndMessaging::{
            IDOK, MB_DEFBUTTON2, MB_ICONWARNING, MB_OKCANCEL, MB_SETFOREGROUND, MessageBoxW,
        },
    },
    core::{PCWSTR, PWSTR, w},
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

struct Screen(HPCON);

impl Drop for Screen {
    fn drop(&mut self) {
        unsafe { ClosePseudoConsole(self.0) };
    }
}

struct Shell(HANDLE);
unsafe impl Send for Shell {}

impl Shell {
    fn wait(self) -> u32 {
        let mut code = 1;
        unsafe {
            WaitForSingleObject(self.0, INFINITE);
            let _ = GetExitCodeProcess(self.0, &mut code);
            let _ = CloseHandle(self.0);
        }
        code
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

fn size(columns: u16, rows: u16) -> COORD {
    COORD {
        X: columns.clamp(2, 500) as i16,
        Y: rows.clamp(1, 300) as i16,
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

fn launch(screen: &Screen, root: &Path) -> Reply<(Shell, u32)> {
    let program = system_tool(r"WindowsPowerShell\v1.0\powershell.exe")?;
    let program = program.to_string_lossy();
    let mut line = wide(&format!("\"{program}\" -NoLogo"));
    let program = wide(&program);
    let root = root.to_string_lossy();
    let root = wide(root.strip_prefix(r"\\?\").unwrap_or(&root));
    let mut length = 0;
    unsafe {
        let _ = SetConsoleCtrlHandler(None, false);
        let _ = InitializeProcThreadAttributeList(None, 1, None, &mut length);
        let mut storage = vec![0usize; length.div_ceil(size_of::<usize>())];
        let attributes = LPPROC_THREAD_ATTRIBUTE_LIST(storage.as_mut_ptr().cast::<c_void>());
        InitializeProcThreadAttributeList(Some(attributes), 1, None, &mut length)
            .map_err(|_| "failed")?;
        let mut startup = STARTUPINFOEXW::default();
        startup.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.lpAttributeList = attributes;
        let mut process = PROCESS_INFORMATION::default();
        let started = UpdateProcThreadAttribute(
            attributes,
            0,
            PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
            Some(screen.0.0 as *const c_void),
            size_of::<HPCON>(),
            None,
            None,
        )
        .and_then(|()| {
            CreateProcessW(
                PCWSTR(program.as_ptr()),
                Some(PWSTR(line.as_mut_ptr())),
                None,
                None,
                false,
                EXTENDED_STARTUPINFO_PRESENT,
                None,
                PCWSTR(root.as_ptr()),
                &startup.StartupInfo,
                &mut process,
            )
        });
        DeleteProcThreadAttributeList(attributes);
        started.map_err(|_| "failed")?;
        let _ = CloseHandle(process.hThread);
        Ok((Shell(process.hProcess), process.dwProcessId))
    }
}

fn parents() -> Vec<u32> {
    let mut found = Vec::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return found;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            found.push(entry.th32ParentProcessID);
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    found
}

impl Terminals {
    fn start(
        &self,
        window: &str,
        russian: bool,
        root: &Path,
        dimensions: COORD,
        emit: impl Fn(Event) + Send + 'static,
    ) -> Reply<String> {
        if !root.is_dir() {
            return Err("missing");
        }
        let (source, mut keyboard) = std::io::pipe().map_err(|_| "failed")?;
        let (mut display, target) = std::io::pipe().map_err(|_| "failed")?;
        let screen = unsafe {
            CreatePseudoConsole(
                dimensions,
                HANDLE(source.as_raw_handle()),
                HANDLE(target.as_raw_handle()),
                0,
            )
        }
        .map(Screen)
        .map_err(|_| "failed")?;
        drop((source, target));
        let flow = Arc::new(Flow::new());
        let id = self.next.fetch_add(1, Ordering::Relaxed).to_string();
        let (input, typed) = mpsc::channel::<Vec<u8>>();
        let shell = {
            let mut sessions = self.sessions.lock().map_err(|_| "failed")?;
            if sessions.len() >= MAX_TERMINALS {
                return Err("limit");
            }
            let (shell, pid) = launch(&screen, root)?;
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
            shell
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
            let Some(russian) = terminals.busy(|_, session| session.window == label) else {
                return;
            };
            api.prevent_close();
            if terminals.asking.swap(true, Ordering::AcqRel) {
                return;
            }
            let window = window.clone();
            let owner = window.hwnd().map(|owner| owner.0 as isize).unwrap_or(0);
            thread::spawn(move || {
                let text = wide(if russian {
                    "В терминале ещё работает программа. Закрыть окно и завершить её?"
                } else {
                    "A program is still running in the terminal. Close the window and stop it?"
                });
                let answer = unsafe {
                    MessageBoxW(
                        Some(HWND(owner as *mut _)),
                        PCWSTR(text.as_ptr()),
                        w!("Genyxo Desktop"),
                        MB_OKCANCEL | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SETFOREGROUND,
                    )
                };
                terminals.asking.store(false, Ordering::Release);
                if answer == IDOK {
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
    let terminals = terminals.inner().clone();
    let label = window.label().to_owned();
    blocking(move || {
        terminals.start(&label, russian, &root, size(columns, rows), move |event| {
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
    unsafe { ResizePseudoConsole(screen.0, size(columns, rows)) }.map_err(|_| "failed")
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
    use std::{
        env,
        time::{Duration, Instant},
    };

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
                &env::temp_dir(),
                size(100, 30),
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
        type_line(&terminals, &id, "'при' + 'вет' + (6*7)");
        until(&received, &terminals, &id, "привет42");
        assert!(terminals.busy(|_, _| true).is_none());
        assert!(terminals.with("code-window", &id, |_| ()).is_err());
        type_line(
            &terminals,
            &id,
            "'on' + 'line'; ping -n 30 127.0.0.1 | Out-Null",
        );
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
        until(&received, &terminals, &id, "PS ");
        type_line(&terminals, &id, "exit 7");
        assert_eq!(ended(&received), 7);
        assert!(interrupted.elapsed() < Duration::from_secs(15));
        assert!(terminals.with("main", &id, |_| ()).is_err());
    }

    #[test]
    fn closing_ends_the_shell_even_while_output_is_unread() {
        let terminals = Terminals::default();
        let (id, received) = open(&terminals);
        type_line(&terminals, &id, "while(1){'x'*90}");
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
