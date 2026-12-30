use crate::browser_link::{HOST, Reader, Writer, attend};
use sha2::{Digest, Sha256};
use std::{
    os::windows::{io::AsRawHandle, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::Duration,
};
use tauri::AppHandle;
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeServer, ServerOptions};
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE},
        System::{
            Pipes::{GetNamedPipeClientProcessId, GetNamedPipeServerProcessId},
            Registry::{HKEY_CURRENT_USER, REG_SZ, RegDeleteKeyW, RegSetKeyValueW},
            Threading::{
                CREATE_BREAKAWAY_FROM_JOB, OpenProcess, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
            },
        },
    },
    core::{PCWSTR, PWSTR},
};

const BROWSERS: [&str; 3] = ["Google\\Chrome", "Microsoft\\Edge", "Chromium"];
const RETRY: Duration = Duration::from_secs(5);

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

fn name() -> String {
    let person = ["USERDOMAIN", "USERNAME"]
        .map(|key| std::env::var(key).unwrap_or_default())
        .join("\\");
    let mark: String = Sha256::digest(person.to_lowercase().as_bytes())
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("\\\\.\\pipe\\genyxo-desktop-{mark}")
}

fn program(process: u32) -> Option<PathBuf> {
    let mut text = [0u16; 1024];
    let mut size = u32::try_from(text.len()).ok()?;
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let found = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(text.as_mut_ptr()),
            &raw mut size,
        );
        let _ = CloseHandle(handle);
        found.ok()?;
    }
    PathBuf::from(String::from_utf16_lossy(&text[..size as usize]))
        .canonicalize()
        .ok()
}

fn ours(
    pipe: &impl AsRawHandle,
    other: unsafe fn(HANDLE, *mut u32) -> windows::core::Result<()>,
) -> bool {
    let mut process = 0;
    let own = std::env::current_exe().and_then(|path| path.canonicalize());
    unsafe { other(HANDLE(pipe.as_raw_handle()), &raw mut process) }.is_ok()
        && own.is_ok_and(|own| program(process) == Some(own))
}

pub(crate) async fn reach() -> Option<(Reader, Writer)> {
    let pipe = ClientOptions::new().open(name()).ok()?;
    if !ours(&pipe, |pipe, id| unsafe {
        GetNamedPipeServerProcessId(pipe, id)
    }) {
        return None;
    }
    let (reader, writer) = tokio::io::split(pipe);
    Some((Box::new(reader), Box::new(writer)))
}

async fn doors(app: &AppHandle) -> std::io::Result<()> {
    let name = name();
    let mut door: NamedPipeServer = ServerOptions::new()
        .first_pipe_instance(true)
        .create(&name)?;
    loop {
        door.connect().await?;
        let next = ServerOptions::new().create(&name)?;
        let guest = std::mem::replace(&mut door, next);
        if ours(&guest, |pipe, id| unsafe {
            GetNamedPipeClientProcessId(pipe, id)
        }) {
            let (reader, writer) = tokio::io::split(guest);
            attend(app.clone(), Box::new(reader), Box::new(writer));
        }
    }
}

pub(crate) async fn listen(app: AppHandle) {
    loop {
        let _ = doors(&app).await;
        tokio::time::sleep(RETRY).await;
    }
}

pub(crate) fn launch() {
    let Ok(program) = std::env::current_exe() else {
        return;
    };
    let start = |flags: u32| {
        Command::new(&program)
            .creation_flags(flags)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
    };
    if start(CREATE_BREAKAWAY_FROM_JOB.0).is_err() {
        let _ = start(0);
    }
}

fn key(browser: &str) -> Vec<u16> {
    wide(&format!(
        "Software\\{browser}\\NativeMessagingHosts\\{HOST}"
    ))
}

pub(crate) fn register(card: &Path) -> Result<(), ()> {
    let value = wide(card.to_str().ok_or(())?);
    for browser in BROWSERS {
        let key = key(browser);
        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                PCWSTR(key.as_ptr()),
                PCWSTR::null(),
                REG_SZ.0,
                Some(value.as_ptr().cast()),
                u32::try_from(size_of_val(value.as_slice())).map_err(|_| ())?,
            )
        }
        .ok()
        .map_err(|_| ())?;
    }
    Ok(())
}

pub(crate) fn unregister() {
    for browser in BROWSERS {
        let key = key(browser);
        let _ = unsafe { RegDeleteKeyW(HKEY_CURRENT_USER, PCWSTR(key.as_ptr())) };
    }
}
