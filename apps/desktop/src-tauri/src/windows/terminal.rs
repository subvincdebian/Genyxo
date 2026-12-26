use super::process::system_tool;
use crate::code_workspace::Reply;
use std::{
    ffi::c_void,
    io::{PipeReader, PipeWriter},
    os::windows::io::AsRawHandle,
    path::Path,
};
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE},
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
    },
    core::{PCWSTR, PWSTR},
};

pub(crate) struct Screen(HPCON);

impl Drop for Screen {
    fn drop(&mut self) {
        unsafe { ClosePseudoConsole(self.0) };
    }
}

pub(crate) struct Shell(HANDLE);
unsafe impl Send for Shell {}

impl Shell {
    pub(crate) fn wait(self) -> u32 {
        let mut code = 1;
        unsafe {
            WaitForSingleObject(self.0, INFINITE);
            let _ = GetExitCodeProcess(self.0, &mut code);
            let _ = CloseHandle(self.0);
        }
        code
    }
}

impl Screen {
    pub(crate) fn resize(&self, dimensions: (u16, u16)) -> Reply<()> {
        unsafe { ResizePseudoConsole(self.0, size(dimensions)) }.map_err(|_| "failed")
    }
}

pub(crate) struct Opened {
    pub(crate) screen: Screen,
    pub(crate) shell: Shell,
    pub(crate) pid: u32,
    pub(crate) keyboard: PipeWriter,
    pub(crate) display: PipeReader,
}

pub(crate) fn open(root: &Path, dimensions: (u16, u16)) -> Reply<Opened> {
    let (source, keyboard) = std::io::pipe().map_err(|_| "failed")?;
    let (display, target) = std::io::pipe().map_err(|_| "failed")?;
    let screen = unsafe {
        CreatePseudoConsole(
            size(dimensions),
            HANDLE(source.as_raw_handle()),
            HANDLE(target.as_raw_handle()),
            0,
        )
    }
    .map(Screen)
    .map_err(|_| "failed")?;
    drop((source, target));
    let (shell, pid) = launch(&screen, root)?;
    Ok(Opened {
        screen,
        shell,
        pid,
        keyboard,
        display,
    })
}

fn size((columns, rows): (u16, u16)) -> COORD {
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

pub(crate) fn parents() -> Vec<u32> {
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
