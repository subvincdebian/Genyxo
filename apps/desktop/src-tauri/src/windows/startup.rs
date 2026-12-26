use crate::desktop_prefs::{FAILED, HIDDEN, Reply, show_main};
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use windows::{
    Win32::{
        Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError},
        System::{
            Registry::{
                HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW,
                RegSetKeyValueW,
            },
            Threading::{CreateEventW, INFINITE, SetEvent, WaitForSingleObject},
        },
        UI::WindowsAndMessaging::{ASFW_ANY, AllowSetForegroundWindow},
    },
    core::{PCWSTR, w},
};

const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const VALUE: PCWSTR = w!("Genyxo Desktop");
const CACHE: [&str; 10] = [
    "Default/Cache",
    "Default/Code Cache",
    "Default/GPUCache",
    "Default/DawnGraphiteCache",
    "Default/DawnWebGPUCache",
    "Default/Shared Dictionary",
    "GrShaderCache",
    "GraphiteDawnCache",
    "ShaderCache",
    "component_crx_cache",
];

pub(crate) fn web_cache(folder: &Path) -> Vec<PathBuf> {
    CACHE
        .iter()
        .map(|part| folder.join("EBWebView").join(part))
        .collect()
}

pub(crate) fn web_local(folder: &Path) -> Vec<PathBuf> {
    ["Local Storage", "IndexedDB", "Session Storage"]
        .iter()
        .map(|part| folder.join("EBWebView/Default").join(part))
        .collect()
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

fn launch_line(hidden: bool) -> Option<String> {
    let path = std::env::current_exe().ok()?;
    let path = path.to_str()?;
    Some(if hidden {
        format!("\"{path}\" {HIDDEN}")
    } else {
        format!("\"{path}\"")
    })
}

pub(crate) fn autostart() -> bool {
    let mut buffer = [0_u16; 1024];
    let mut size = size_of_val(&buffer) as u32;
    let found = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            RUN,
            VALUE,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if found.is_err() {
        return false;
    }
    let length = buffer.iter().position(|c| *c == 0).unwrap_or(buffer.len());
    let saved = String::from_utf16_lossy(&buffer[..length]).to_lowercase();
    launch_line(false).is_some_and(|line| saved.starts_with(&line.to_lowercase()))
}

pub(crate) fn set_autostart(on: bool, hidden: bool) -> Reply<()> {
    if !on {
        if autostart() {
            unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, VALUE) }
                .ok()
                .map_err(|_| FAILED)?;
        }
        return Ok(());
    }
    let line = wide(&launch_line(hidden).ok_or(FAILED)?);
    unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            RUN,
            VALUE,
            REG_SZ.0,
            Some(line.as_ptr().cast()),
            size_of_val(line.as_slice()) as u32,
        )
    }
    .ok()
    .map_err(|_| FAILED)
}

pub(crate) fn only_one() -> bool {
    let Ok(event) = (unsafe { CreateEventW(None, false, false, w!("Local\\GenyxoDesktop.Show")) })
    else {
        return true;
    };
    if unsafe { GetLastError() } != ERROR_ALREADY_EXISTS {
        return true;
    }
    if !std::env::args().any(|word| word == HIDDEN) {
        unsafe {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let _ = SetEvent(event);
        }
    }
    false
}

pub(crate) fn listen_for_second_start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let Ok(event) =
            (unsafe { CreateEventW(None, false, false, w!("Local\\GenyxoDesktop.Show")) })
        else {
            return;
        };
        while unsafe { WaitForSingleObject(event, INFINITE) }.0 == 0 {
            let handle = app.clone();
            if app.run_on_main_thread(move || show_main(&handle)).is_err() {
                return;
            }
        }
    });
}

pub(crate) fn restart(app: &AppHandle) -> Reply<()> {
    let line = std::env::current_exe().map_err(|_| FAILED)?;
    std::process::Command::new(line)
        .arg("--again")
        .spawn()
        .map_err(|_| FAILED)?;
    app.exit(0);
    Ok(())
}

pub(crate) fn wait_for_previous() {
    if !std::env::args().any(|word| word == "--again") {
        return;
    }
    for _ in 0..100 {
        let event = unsafe { CreateEventW(None, false, false, w!("Local\\GenyxoDesktop.Show")) };
        let taken = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        if let Ok(event) = event {
            let _ = unsafe { CloseHandle(event) };
        }
        if !taken {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}
