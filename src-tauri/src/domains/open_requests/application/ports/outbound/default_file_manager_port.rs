pub trait DefaultFileManagerPort: Send + Sync {
    /// True when Fithuner opens folders for the desktop (the default application of `inode/directory`).
    fn is_default_file_manager(&self) -> bool;
}
