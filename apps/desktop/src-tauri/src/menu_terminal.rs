//! Manual Windows console convenience. The renderer cannot send or receive shell I/O.
use crate::menu_window::{BACKGROUND, MenuLease, still_foreground, trusted_owner};
use std::{ffi::OsString, os::windows::ffi::OsStringExt, path::PathBuf};
use tauri::WebviewWindow;
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE, HWND},
        Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
        System::{
            SystemInformation::{GetSystemDirectoryW, GetSystemWindowsDirectoryW},
            Threading::{
                CREATE_NEW_CONSOLE, CREATE_UNICODE_ENVIRONMENT, CreateProcessW, GetCurrentProcess,
                OpenProcessToken, PROCESS_INFORMATION, STARTUPINFOW,
            },
        },
        UI::WindowsAndMessaging::{
            IDCANCEL, IDOK, IsWindow, MB_DEFBUTTON2, MB_ICONQUESTION, MB_OKCANCEL,
            MB_SETFOREGROUND, MessageBoxW,
        },
    },
    core::{PCWSTR, PWSTR, w},
};

const UNAVAILABLE: &str = "Windows Command Prompt unavailable";

#[derive(Debug)]
struct TerminalRecipe {
    /// The window opens the OS-owned binary and uses the OS directory as its only working path.
    executable: Vec<u16>,
    directory: Vec<u16>,
    command_line: Vec<u16>,
    environment: Vec<u16>,
}

fn read_directory(get: impl FnOnce(&mut [u16]) -> u32) -> Result<Vec<u16>, &'static str> {
    let mut buffer = vec![0; 32768];
    let n = get(&mut buffer) as usize;
    if n == 0 || n >= buffer.len() || buffer[n] != 0 {
        return Err(UNAVAILABLE);
    }
    buffer.truncate(n);
    let path = PathBuf::from(OsString::from_wide(&buffer));
    if !path.is_absolute() {
        return Err(UNAVAILABLE);
    }
    Ok(buffer)
}

fn terminal_recipe() -> Result<TerminalRecipe, &'static str> {
    let directory = read_directory(|buffer| unsafe { GetSystemDirectoryW(Some(buffer)) })?;
    let root = read_directory(|buffer| unsafe { GetSystemWindowsDirectoryW(Some(buffer)) })?;
    let mut executable = directory.clone();
    if executable.last() != Some(&u16::from(b'\\')) {
        executable.push(u16::from(b'\\'));
    }
    executable.extend("cmd.exe".encode_utf16());

    // Construct a new, sorted environment block. Never read any parent environment variable.
    let mut environment = Vec::new();
    for (key, value) in [
        ("ComSpec=", &executable),
        ("Path=", &directory),
        ("SystemRoot=", &root),
        ("windir=", &root),
    ] {
        environment.extend(key.encode_utf16());
        environment.extend(value);
        environment.push(0);
    }
    environment.push(0);
    executable.push(0);
    Ok(TerminalRecipe {
        executable,
        directory: directory.into_iter().chain([0]).collect(),
        // The /d startup switch suppresses registry AutoRun. No /c, /k, or command payload.
        command_line: "cmd.exe /d\0".encode_utf16().collect(),
        environment,
    })
}

pub(crate) fn process_is_elevated() -> Result<bool, &'static str> {
    let mut token = HANDLE::default();
    let mut elevation = TOKEN_ELEVATION::default();
    let mut length = 0;
    let size = size_of::<TOKEN_ELEVATION>() as u32;
    // All handles/pointers are Win32 owned or typed, non-null Rust buffers of the stated size.
    unsafe {
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).map_err(|_| UNAVAILABLE)?;
        let read = GetTokenInformation(
            token,
            TokenElevation,
            Some((&mut elevation as *mut TOKEN_ELEVATION).cast()),
            size,
            &mut length,
        );
        let closed = CloseHandle(token);
        read.and(closed).map_err(|_| UNAVAILABLE)?;
    }
    if length != size {
        return Err(UNAVAILABLE);
    }
    Ok(elevation.TokenIsElevated != 0)
}

fn request_terminal(owner: isize) -> Result<bool, &'static str> {
    if process_is_elevated()? {
        return Err("Open Genyxo Desktop without administrator privileges to use Command Prompt");
    }
    let mut recipe = terminal_recipe()?;
    let hwnd = HWND(owner as *mut _);
    let owner = Some(hwnd);
    // The native, default-Cancel prompt is required even if someone invokes IPC directly.
    // Nothing rendered by the caller determines its caption, text, or response.
    if !unsafe { IsWindow(owner) }.as_bool() {
        return Err(UNAVAILABLE);
    }
    if !still_foreground(hwnd) {
        return Err(BACKGROUND);
    }
    let result = unsafe {
        MessageBoxW(
            owner,
            w!(
                "Open a separate Windows Command Prompt?\n\nOnly you can type commands in this window. Genyxo does not send commands or read their output."
            ),
            w!("Genyxo Desktop · Windows Command Prompt"),
            MB_OKCANCEL | MB_DEFBUTTON2 | MB_ICONQUESTION | MB_SETFOREGROUND,
        )
    };
    match result {
        IDCANCEL => return Ok(false),
        IDOK if unsafe { IsWindow(owner) }.as_bool() => (),
        _ => return Err(UNAVAILABLE),
    }

    let startup = STARTUPINFOW {
        cb: size_of::<STARTUPINFOW>() as u32,
        ..Default::default()
    };
    let mut process = PROCESS_INFORMATION::default();
    // Explicit application, writable NUL-terminated command line, Unicode environment,
    // explicit system CWD and independent console. No handle inheritance or app-owned I/O.
    unsafe {
        CreateProcessW(
            PCWSTR(recipe.executable.as_ptr()),
            Some(PWSTR(recipe.command_line.as_mut_ptr())),
            None,
            None,
            false,
            CREATE_NEW_CONSOLE | CREATE_UNICODE_ENVIRONMENT,
            Some(recipe.environment.as_ptr().cast()),
            PCWSTR(recipe.directory.as_ptr()),
            &startup,
            &mut process,
        )
        .map_err(|_| UNAVAILABLE)?;
        let _ = CloseHandle(process.hThread);
        let _ = CloseHandle(process.hProcess);
    }
    Ok(true)
}

#[tauri::command]
pub(crate) async fn desktop_menu_open_terminal(
    window: WebviewWindow,
) -> Result<bool, &'static str> {
    let owner = trusted_owner(&window)?;
    let lease = MenuLease::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        request_terminal(owner)
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn string(buffer: &[u16]) -> String {
        String::from_utf16_lossy(buffer)
    }

    #[test]
    fn fixed_terminal_recipe_has_no_parent_path_environment_or_command_payload() {
        let recipe = terminal_recipe().unwrap();
        assert_eq!(string(&recipe.command_line), "cmd.exe /d\0");
        let exe = string(&recipe.executable);
        let cwd = string(&recipe.directory);
        assert_eq!(
            exe,
            format!("{}\\cmd.exe\0", cwd.trim_end_matches(['\0', '\\']))
        );
        let environment = string(&recipe.environment);
        let vars: Vec<_> = environment.split('\0').collect();
        assert_eq!(vars.len(), 6);
        assert_eq!(vars[0], format!("ComSpec={}", exe.trim_end_matches('\0')));
        assert_eq!(vars[1], format!("Path={}", cwd.trim_end_matches('\0')));
        assert!(vars[2].starts_with("SystemRoot="));
        assert_eq!(vars[2]["SystemRoot=".len()..], vars[3]["windir=".len()..]);
        assert_eq!(vars[4..], ["", ""]);
    }

    #[test]
    fn windows_token_is_read_and_directory_lookup_fails_closed() {
        assert!(process_is_elevated().is_ok());
        assert_eq!(read_directory(|_| 0), Err(UNAVAILABLE));
        assert_eq!(
            read_directory(|buffer| buffer.len() as u32),
            Err(UNAVAILABLE)
        );
        assert_eq!(
            read_directory(|buffer| {
                buffer[0] = u16::from(b'.');
                1
            }),
            Err(UNAVAILABLE)
        );
    }
}
