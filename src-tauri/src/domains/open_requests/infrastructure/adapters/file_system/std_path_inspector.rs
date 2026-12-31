use std::io::ErrorKind;
use std::path::Path;

use crate::domains::open_requests::application::PathInspectorPort;
use crate::domains::open_requests::domain::PathKind;

pub struct StdPathInspector;

impl PathInspectorPort for StdPathInspector {
    /// Symbolic links are followed, so a link to a folder counts as a folder.
    fn kind_of(&self, path: &Path) -> PathKind {
        match std::fs::metadata(path) {
            Ok(metadata) if metadata.is_dir() => PathKind::Directory,
            Ok(_) => PathKind::File,
            Err(error) if error.kind() == ErrorKind::NotFound => PathKind::Missing,
            Err(_) => PathKind::Unreadable,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_files_and_missing_paths_are_told_apart() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("note.txt");
        std::fs::write(&file, "text").unwrap();
        let inspector = StdPathInspector;

        assert_eq!(inspector.kind_of(folder.path()), PathKind::Directory);
        assert_eq!(inspector.kind_of(&file), PathKind::File);
        assert_eq!(
            inspector.kind_of(&folder.path().join("missing")),
            PathKind::Missing
        );
    }
}
