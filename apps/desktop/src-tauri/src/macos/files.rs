use std::{ffi::OsStr, fs::Metadata, os::unix::ffi::OsStrExt};

pub(crate) fn linked(meta: &Metadata) -> bool {
    meta.file_type().is_symlink()
}

pub(crate) fn hidden(name: &OsStr, meta: &Metadata) -> bool {
    linked(meta) || name.as_bytes().starts_with(b".")
}

#[cfg(product)]
pub(crate) fn away(meta: &Metadata) -> bool {
    const DATALESS: u32 = 0x4000_0000;
    std::os::macos::fs::MetadataExt::st_flags(meta) & DATALESS != 0
}

#[cfg(product)]
pub(crate) fn unseen(symbol: char) -> bool {
    matches!(symbol, '\\' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
}

#[cfg(product)]
pub(crate) fn stay(options: &mut std::fs::OpenOptions) {
    use std::os::unix::fs::OpenOptionsExt;
    options.custom_flags(libc::O_NOFOLLOW);
}

#[cfg(product)]
pub(crate) fn place(file: &std::fs::File) -> Option<std::path::PathBuf> {
    use std::os::fd::AsRawFd;
    let mut name = [0u8; libc::PATH_MAX as usize];
    let done = unsafe { libc::fcntl(file.as_raw_fd(), libc::F_GETPATH, name.as_mut_ptr()) };
    let size = name.iter().position(|byte| *byte == 0)?;
    (done == 0).then(|| OsStr::from_bytes(&name[..size]).into())
}

#[cfg(test)]
pub(crate) fn scratch() -> std::path::PathBuf {
    std::env::temp_dir().canonicalize().unwrap()
}

#[cfg(all(test, product))]
mod tests {
    use super::unseen;

    #[test]
    fn names_that_only_look_different_are_refused() {
        assert!(".g\u{200c}it".chars().any(unseen));
        assert!(!"Проект 2026.md".chars().any(unseen));
    }
}
