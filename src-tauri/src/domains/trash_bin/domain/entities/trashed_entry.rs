use std::path::PathBuf;

use crate::domains::trash_bin::domain::TrashedEntryKind;

// macOS has no trash listing, so it never builds an entry.
#[cfg_attr(target_os = "macos", allow(dead_code))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashedEntry {
    pub id: String,
    pub name: String,
    pub original_parent: PathBuf,
    pub deleted_at_millis: Option<i64>,
    pub kind: TrashedEntryKind,
    pub size_in_bytes: Option<u64>,
}

impl TrashedEntry {
    pub fn original_path(&self) -> PathBuf {
        self.original_parent.join(&self.name)
    }
}
