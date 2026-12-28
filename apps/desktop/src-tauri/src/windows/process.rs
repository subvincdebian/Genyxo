use crate::code_workspace::{Reply, valid_command};
use std::{
    env,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const NO_WINDOW: u32 = 0x0800_0000;

pub(crate) fn quiet(command: &mut Command) -> &mut Command {
    command.creation_flags(NO_WINDOW)
}

pub(crate) fn ssh() -> Reply<PathBuf> {
    system_tool("OpenSSH\\ssh.exe")
}

pub(crate) fn github() -> PathBuf {
    env::var_os("ProgramFiles")
        .map(|root| PathBuf::from(root).join("GitHub CLI").join("gh.exe"))
        .filter(|path| path.is_file())
        .unwrap_or_else(|| PathBuf::from("gh.exe"))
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

pub(crate) fn oem_text(raw: &[u8]) -> Option<String> {
    let length = i32::try_from(raw.len()).ok()?;
    let mut wide = vec![0u16; raw.len()];
    let written =
        unsafe { MultiByteToWideChar(1, 0, raw.as_ptr(), length, wide.as_mut_ptr(), length) };
    (written > 0).then(|| String::from_utf16_lossy(&wide[..written as usize]))
}

pub(crate) fn shell(root: &Path, line: &str) -> Reply<Command> {
    valid_command(line)?;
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
