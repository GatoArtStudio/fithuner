use std::path::Path;

pub trait EntryCheckerPort: Send + Sync {
    fn entry_exists(&self, path: &Path) -> bool;
}
