use super::process::{login_shell, table, tool_path};
use crate::code_workspace::Reply;
use std::{
    fs::File,
    io,
    os::{
        fd::{AsRawFd, FromRawFd, OwnedFd},
        unix::process::{CommandExt, ExitStatusExt},
    },
    path::Path,
    process::{Child, Command},
    ptr,
};

pub(crate) struct Screen(OwnedFd);

pub(crate) struct Shell(Child);

pub(crate) struct Opened {
    pub(crate) screen: Screen,
    pub(crate) shell: Shell,
    pub(crate) pid: u32,
    pub(crate) keyboard: File,
    pub(crate) display: File,
}

fn size((columns, rows): (u16, u16)) -> libc::winsize {
    libc::winsize {
        ws_col: columns.clamp(2, 500),
        ws_row: rows.clamp(1, 300),
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}

impl Screen {
    pub(crate) fn resize(&self, dimensions: (u16, u16)) -> Reply<()> {
        let size = size(dimensions);
        (unsafe { libc::ioctl(self.0.as_raw_fd(), libc::TIOCSWINSZ, &raw const size) } == 0)
            .then_some(())
            .ok_or("failed")
    }
}

impl Shell {
    pub(crate) fn wait(mut self) -> u32 {
        self.0.wait().map_or(1, |status| {
            status
                .code()
                .or_else(|| status.signal().map(|signal| 128 + signal))
                .and_then(|code| u32::try_from(code).ok())
                .unwrap_or(1)
        })
    }
}

fn pair(dimensions: (u16, u16)) -> io::Result<(OwnedFd, OwnedFd)> {
    let (mut main, mut side) = (-1, -1);
    let mut size = size(dimensions);
    let opened = unsafe {
        libc::openpty(
            &mut main,
            &mut side,
            ptr::null_mut(),
            ptr::null_mut(),
            &mut size,
        )
    };
    if opened != 0 {
        return Err(io::Error::last_os_error());
    }
    let ends = unsafe { (OwnedFd::from_raw_fd(main), OwnedFd::from_raw_fd(side)) };
    for end in [&ends.0, &ends.1] {
        if unsafe { libc::fcntl(end.as_raw_fd(), libc::F_SETFD, libc::FD_CLOEXEC) } != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(ends)
}

fn begin(root: &Path, dimensions: (u16, u16)) -> io::Result<Opened> {
    let (main, side) = pair(dimensions)?;
    let mut command = Command::new(login_shell());
    command
        .arg("-l")
        .current_dir(root)
        .env("PATH", tool_path())
        .env("TERM", "xterm-256color")
        .env("COLORTERM", "truecolor")
        .env("TERM_PROGRAM", "Genyxo")
        .stdin(side.try_clone()?)
        .stdout(side.try_clone()?)
        .stderr(side);
    if std::env::var_os("LANG").is_none() {
        command.env("LANG", "en_US.UTF-8");
    }
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() < 0 || libc::ioctl(0, libc::TIOCSCTTY.into(), 0) != 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let shell = command.spawn()?;
    Ok(Opened {
        pid: shell.id(),
        shell: Shell(shell),
        keyboard: File::from(main.try_clone()?),
        display: File::from(main.try_clone()?),
        screen: Screen(main),
    })
}

pub(crate) fn open(root: &Path, dimensions: (u16, u16)) -> Reply<Opened> {
    begin(root, dimensions).map_err(|_| "failed")
}

pub(crate) fn parents() -> Vec<u32> {
    table().into_iter().map(|(_, parent)| parent).collect()
}
