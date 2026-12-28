use crate::code_workspace::{Reply, valid_command};
use std::{
    env,
    ffi::OsString,
    io::Read,
    os::unix::{ffi::OsStringExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::OnceLock,
    time::Duration,
};

const MARK: &str = "GENYXO_ENVIRONMENT";
const PATIENCE: Duration = Duration::from_secs(5);
const USUAL: &str = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

pub(crate) fn login_shell() -> PathBuf {
    env::var_os("SHELL")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute() && path.is_file())
        .unwrap_or_else(|| PathBuf::from("/bin/zsh"))
}

fn path_in(output: &[u8]) -> Option<OsString> {
    let start = output
        .windows(MARK.len())
        .position(|part| part == MARK.as_bytes())?
        + MARK.len();
    output[start..]
        .split(|byte| *byte == 0)
        .find_map(|entry| entry.strip_prefix(b"PATH="))
        .filter(|value| !value.is_empty())
        .map(|value| OsString::from_vec(value.to_vec()))
}

fn ask_shell() -> Option<OsString> {
    let mut child = Command::new(login_shell())
        .args([
            "-i",
            "-l",
            "-c",
            &format!("printf {MARK}; /usr/bin/env -0; exit"),
        ])
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut source = child.stdout.take()?;
    let (send, receive) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut output = Vec::new();
        let _ = source.read_to_end(&mut output);
        let _ = send.send(output);
    });
    let output = receive.recv_timeout(PATIENCE).ok();
    if output.is_none() {
        terminate(child.id());
    }
    let _ = child.wait();
    path_in(&output?)
}

pub(crate) fn tool_path() -> &'static OsString {
    static FOUND: OnceLock<OsString> = OnceLock::new();
    FOUND.get_or_init(|| ask_shell().unwrap_or_else(|| USUAL.into()))
}

pub(crate) fn quiet(command: &mut Command) -> &mut Command {
    command.env("PATH", tool_path()).process_group(0)
}

pub(crate) fn ssh() -> Reply<PathBuf> {
    Ok("/usr/bin/ssh".into())
}

pub(crate) fn github() -> PathBuf {
    "gh".into()
}

pub(crate) fn oem_text(_: &[u8]) -> Option<String> {
    None
}

pub(crate) fn shell(root: &Path, line: &str) -> Reply<Command> {
    valid_command(line)?;
    let mut command = Command::new("/bin/zsh");
    command.args(["-c", line]).current_dir(root);
    Ok(command)
}

pub(crate) fn table() -> Vec<(u32, u32)> {
    Command::new("/bin/ps")
        .args(["-A", "-o", "pid=,ppid="])
        .output()
        .map(|found| {
            String::from_utf8_lossy(&found.stdout)
                .lines()
                .filter_map(|line| {
                    let mut parts = line.split_whitespace().map(str::parse::<u32>);
                    Some((parts.next()?.ok()?, parts.next()?.ok()?))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn family(root: u32, table: &[(u32, u32)]) -> Vec<u32> {
    let mut found = vec![root];
    let mut index = 0;
    while let Some(parent) = found.get(index).copied() {
        for (pid, owner) in table {
            if *owner == parent && !found.contains(pid) {
                found.push(*pid);
            }
        }
        index += 1;
    }
    found
}

pub(crate) fn terminate(pid: u32) {
    let Ok(group) = i32::try_from(pid) else {
        return;
    };
    if group <= 1 {
        return;
    }
    let members = family(pid, &table());
    unsafe { libc::killpg(group, libc::SIGKILL) };
    for member in members {
        if let Ok(member) = i32::try_from(member) {
            unsafe { libc::kill(member, libc::SIGKILL) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_descendants_belong_to_a_command() {
        let table = [(10, 1), (11, 10), (12, 11), (13, 1), (14, 13)];
        assert_eq!(family(10, &table), [10, 11, 12]);
        assert_eq!(family(99, &table), [99]);
    }

    #[test]
    fn the_tool_path_ignores_greetings_and_falls_back() {
        let output = [b"hello\n", MARK.as_bytes(), b"A=1\0PATH=/x:/y\0B=2\0"].concat();
        assert_eq!(path_in(&output), Some("/x:/y".into()));
        assert_eq!(path_in(b"PATH=/x\0"), None);
        assert!(!tool_path().is_empty());
        assert!(table().iter().any(|(pid, _)| *pid == std::process::id()));
    }
}
