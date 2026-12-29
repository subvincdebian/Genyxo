use std::{ffi::OsStr, fs::Metadata, os::windows::fs::MetadataExt};

const REPARSE: u32 = 0x400;
const SKIP: u32 = 0x2 | 0x4 | REPARSE;

pub(crate) fn linked(meta: &Metadata) -> bool {
    meta.file_attributes() & REPARSE != 0
}

pub(crate) fn hidden(_: &OsStr, meta: &Metadata) -> bool {
    meta.file_attributes() & SKIP != 0
}

#[cfg(product)]
pub(crate) fn away(meta: &Metadata) -> bool {
    const OFFLINE: u32 = 0x1000 | 0x4_0000 | 0x40_0000;
    meta.file_attributes() & OFFLINE != 0
}

#[cfg(product)]
pub(crate) fn unseen(_: char) -> bool {
    false
}

#[cfg(product)]
pub(crate) fn stay(options: &mut std::fs::OpenOptions) {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
    options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0);
}

#[cfg(product)]
pub(crate) fn place(file: &std::fs::File) -> Option<std::path::PathBuf> {
    use std::os::windows::{ffi::OsStringExt, io::AsRawHandle};
    use windows::Win32::{
        Foundation::HANDLE,
        Storage::FileSystem::{FILE_NAME_NORMALIZED, GetFinalPathNameByHandleW},
    };
    let mut name = vec![0; 32_768];
    let size = unsafe {
        GetFinalPathNameByHandleW(
            HANDLE(file.as_raw_handle()),
            &mut name,
            FILE_NAME_NORMALIZED,
        )
    } as usize;
    (size > 0 && size < name.len()).then(|| std::ffi::OsString::from_wide(&name[..size]).into())
}

#[cfg(test)]
pub(crate) fn scratch() -> std::path::PathBuf {
    std::env::temp_dir()
}
