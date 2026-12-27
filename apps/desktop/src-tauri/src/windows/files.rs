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

#[cfg(test)]
pub(crate) fn scratch() -> std::path::PathBuf {
    std::env::temp_dir()
}
