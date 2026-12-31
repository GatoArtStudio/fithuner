use std::fs::{self, OpenOptions};
use std::io;
use std::path::Path;

use crate::domains::file_operations::application::EntryWriterPort;
use crate::domains::file_operations::domain::FileOperationError;
use crate::domains::shared_kernel::location::{Location, REMOTE_NOT_AVAILABLE_MESSAGE};

pub struct StdEntryWriter;

impl EntryWriterPort for StdEntryWriter {
    fn entry_exists(&self, location: &Location) -> Result<bool, FileOperationError> {
        Ok(fs::symlink_metadata(local_path(location)?).is_ok())
    }

    fn list_entry_names(&self, directory: &Location) -> Result<Vec<String>, FileOperationError> {
        let names = fs::read_dir(local_path(directory)?)
            .map_err(map_io_error)?
            .filter_map(Result::ok)
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        Ok(names)
    }

    fn create_file(&self, location: &Location) -> Result<(), FileOperationError> {
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(local_path(location)?)
            .map(drop)
            .map_err(map_io_error)
    }

    fn create_directory(&self, location: &Location) -> Result<(), FileOperationError> {
        fs::create_dir(local_path(location)?).map_err(map_io_error)
    }

    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileOperationError> {
        fs::rename(local_path(from)?, local_path(to)?).map_err(map_io_error)
    }

    fn delete_permanently(&self, location: &Location) -> Result<(), FileOperationError> {
        let path = local_path(location)?;
        let metadata = fs::symlink_metadata(path).map_err(map_io_error)?;
        let result = if metadata.is_dir() {
            fs::remove_dir_all(path)
        } else {
            fs::remove_file(path)
        };
        result.map_err(map_io_error)
    }
}

fn local_path(location: &Location) -> Result<&Path, FileOperationError> {
    location
        .as_local()
        .ok_or_else(|| FileOperationError::Unexpected(REMOTE_NOT_AVAILABLE_MESSAGE.to_owned()))
}

fn map_io_error(error: io::Error) -> FileOperationError {
    match error.kind() {
        io::ErrorKind::NotFound => FileOperationError::NotFound,
        io::ErrorKind::PermissionDenied => FileOperationError::PermissionDenied,
        io::ErrorKind::AlreadyExists => FileOperationError::AlreadyExists,
        io::ErrorKind::CrossesDevices => FileOperationError::Unexpected(
            "The folders are on different drives, so the item cannot be moved back".into(),
        ),
        _ => FileOperationError::Unexpected(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn local(path: &Path) -> Location {
        Location::from(path.to_path_buf())
    }

    #[test]
    fn creates_a_file_and_refuses_to_overwrite_it() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("note.txt");

        StdEntryWriter.create_file(&local(&path)).unwrap();
        let error = StdEntryWriter.create_file(&local(&path)).unwrap_err();

        assert!(path.is_file());
        assert_eq!(error, FileOperationError::AlreadyExists);
    }

    #[test]
    fn creates_a_directory() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("folder");

        StdEntryWriter.create_directory(&local(&path)).unwrap();

        assert!(path.is_dir());
    }

    #[test]
    fn renames_an_entry() {
        let directory = tempfile::tempdir().unwrap();
        let original = directory.path().join("a.txt");
        let renamed = directory.path().join("b.txt");
        fs::write(&original, "content").unwrap();

        StdEntryWriter
            .rename(&local(&original), &local(&renamed))
            .unwrap();

        assert!(!original.exists());
        assert_eq!(fs::read_to_string(renamed).unwrap(), "content");
    }

    #[test]
    fn deletes_files_and_non_empty_directories() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("a.txt");
        let folder = directory.path().join("folder");
        fs::write(&file, "").unwrap();
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("inner.txt"), "").unwrap();

        StdEntryWriter.delete_permanently(&local(&file)).unwrap();
        StdEntryWriter.delete_permanently(&local(&folder)).unwrap();

        assert!(!file.exists() && !folder.exists());
    }

    #[test]
    fn reports_a_missing_entry_on_delete() {
        let directory = tempfile::tempdir().unwrap();

        let error = StdEntryWriter
            .delete_permanently(&local(&directory.path().join("missing")))
            .unwrap_err();

        assert_eq!(error, FileOperationError::NotFound);
    }

    #[test]
    fn lists_entry_names() {
        let directory = tempfile::tempdir().unwrap();
        fs::write(directory.path().join("a.txt"), "").unwrap();

        let names = StdEntryWriter
            .list_entry_names(&local(directory.path()))
            .unwrap();

        assert_eq!(names, vec!["a.txt".to_string()]);
    }

    #[test]
    fn remote_entries_are_not_available_yet() {
        let remote = Location::parse("remote://nas/home/note.txt").unwrap();
        let not_available = FileOperationError::Unexpected(REMOTE_NOT_AVAILABLE_MESSAGE.to_owned());

        assert_eq!(
            StdEntryWriter.entry_exists(&remote).unwrap_err(),
            not_available
        );
        assert_eq!(
            StdEntryWriter.create_file(&remote).unwrap_err(),
            not_available
        );
        assert_eq!(
            StdEntryWriter.delete_permanently(&remote).unwrap_err(),
            not_available
        );
    }
}
