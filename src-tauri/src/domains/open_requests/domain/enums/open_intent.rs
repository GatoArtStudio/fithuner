/// What another application asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenIntent {
    /// Command line arguments: a folder opens, a file opens its parent with the file selected.
    Open,
    /// "Show in folder": the parent opens with the item selected, also when the item is a folder.
    // Only the desktop service of Linux asks for it.
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    Reveal,
}
