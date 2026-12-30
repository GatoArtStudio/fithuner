use std::path::Path;

use crate::domains::native_drag::application::EntryCheckerPort;

pub struct StdEntryChecker;

impl EntryCheckerPort for StdEntryChecker {
    fn entry_exists(&self, path: &Path) -> bool {
        std::fs::symlink_metadata(path).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_files_and_folders_and_misses_what_is_gone() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("a.txt");
        std::fs::write(&file, "x").unwrap();

        assert!(StdEntryChecker.entry_exists(&file));
        assert!(StdEntryChecker.entry_exists(directory.path()));
        assert!(!StdEntryChecker.entry_exists(&directory.path().join("missing")));
    }
}
