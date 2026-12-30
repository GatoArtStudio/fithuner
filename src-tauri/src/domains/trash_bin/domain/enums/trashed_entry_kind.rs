// macOS has no trash listing, so it never builds an entry or its kind.
#[cfg_attr(target_os = "macos", allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrashedEntryKind {
    File,
    Directory,
}
