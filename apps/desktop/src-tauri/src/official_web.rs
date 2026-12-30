//! Native Account browser handoff only. Never exposed as a renderer command.
pub(crate) fn open_system_browser(url: &str) -> Result<(), &'static str> {
    #[cfg(windows)]
    {
        use windows::{
            Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
            core::{PCWSTR, w},
        };
        let path: Vec<u16> = url.encode_utf16().chain([0]).collect();
        // Win32 receives the exact URL as a parameter, never interpreter text.
        let result = unsafe {
            ShellExecuteW(
                None,
                w!("open"),
                PCWSTR(path.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if result.0 as isize <= 32 {
            Err("Browser unavailable")
        } else {
            Ok(())
        }
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg(url)
            .spawn()
            .map(|_| ())
            .map_err(|_| "Browser unavailable")
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = url;
        Err("Browser unavailable")
    }
}

#[cfg(product)]
pub(crate) fn show_file(file: &std::path::Path) -> Result<(), &'static str> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let file = file.to_string_lossy().replace('/', "\\");
        let root = std::env::var_os("SystemRoot").ok_or("Folder unavailable")?;
        std::process::Command::new(std::path::Path::new(&root).join("explorer.exe"))
            .raw_arg(format!("/select,\"{}\"", file.trim_start_matches(r"\\?\")))
            .spawn()
            .map(|_| ())
            .map_err(|_| "Folder unavailable")
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg("-R")
            .arg(file)
            .spawn()
            .map(|_| ())
            .map_err(|_| "Folder unavailable")
    }
}

pub(crate) fn open_folder(folder: &std::path::Path) -> Result<(), &'static str> {
    #[cfg(windows)]
    {
        let folder = folder.to_string_lossy();
        open_system_browser(&format!("{}\\", folder.trim_end_matches('\\')))
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .args(["-a", "Finder"])
            .arg(folder)
            .spawn()
            .map(|_| ())
            .map_err(|_| "Folder unavailable")
    }
}
