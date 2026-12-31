use std::ffi::OsStr;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};

use crate::domains::file_operations::application::OpeningFolderPort;
use crate::domains::file_operations::domain::{
    CopyInspection, FileOperationError, HEADER_PROBE_BYTES, OpeningFolderEntry,
    is_opening_folder_name,
};

#[cfg(unix)]
const PRIVATE_FOLDER_MODE: u32 = 0o700;
#[cfg(unix)]
const EXECUTE_BITS: u32 = 0o111;
const NOT_AN_OPENING_FOLDER_MESSAGE: &str = "The folder is not one made for opened copies";

/// A folder in the private cache of the user, with one private folder per opened copy inside it.
pub struct StdOpeningFolders {
    root: PathBuf,
}

impl StdOpeningFolders {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    /// Checks the canonical path, so a link on the way cannot place the file somewhere else.
    fn is_directly_inside_opening_folder(
        &self,
        canonical_path: &Path,
    ) -> Result<bool, FileOperationError> {
        let canonical_root = fs::canonicalize(&self.root).map_err(map_io_error)?;
        let Some(canonical_folder) = canonical_path.parent() else {
            return Ok(false);
        };
        Ok(canonical_folder.parent() == Some(canonical_root.as_path())
            && canonical_folder
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(is_opening_folder_name))
    }
}

impl OpeningFolderPort for StdOpeningFolders {
    fn create_private_folder(&self) -> Result<PathBuf, FileOperationError> {
        private_directory_builder()
            .recursive(true)
            .create(&self.root)
            .map_err(map_io_error)?;
        let folder = self.root.join(uuid::Uuid::new_v4().to_string());
        private_directory_builder()
            .create(&folder)
            .map_err(map_io_error)?;
        Ok(folder)
    }

    fn list_folders(&self) -> Result<Vec<OpeningFolderEntry>, FileOperationError> {
        let children = match fs::read_dir(&self.root) {
            Ok(children) => children,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(map_io_error(error)),
        };
        let mut folders = Vec::new();
        for child in children {
            let child = child.map_err(map_io_error)?;
            // A name that is not valid text was not made by this app, so it is never a candidate for removal.
            let Some(name) = child.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            let metadata = fs::symlink_metadata(child.path()).map_err(map_io_error)?;
            folders.push(OpeningFolderEntry {
                name,
                is_real_folder: metadata.file_type().is_dir(),
                modified_at: last_change_in(&child.path(), &metadata)?,
            });
        }
        Ok(folders)
    }

    fn remove_folder(&self, name: &str) -> Result<(), FileOperationError> {
        let folder = self.root.join(name);
        if Path::new(name).file_name() != Some(OsStr::new(name)) {
            return Err(FileOperationError::Unexpected(
                NOT_AN_OPENING_FOLDER_MESSAGE.to_owned(),
            ));
        }
        let metadata = fs::symlink_metadata(&folder).map_err(map_io_error)?;
        if !metadata.file_type().is_dir() {
            return Err(FileOperationError::Unexpected(
                NOT_AN_OPENING_FOLDER_MESSAGE.to_owned(),
            ));
        }
        // The standard library removes what a link points to only as the link itself, never its target.
        fs::remove_dir_all(&folder).map_err(map_io_error)
    }

    fn inspect_copy(&self, path: &Path) -> Result<CopyInspection, FileOperationError> {
        let metadata = fs::symlink_metadata(path).map_err(map_io_error)?;
        let is_regular_file = metadata.file_type().is_file();
        let canonical_path = fs::canonicalize(path).map_err(map_io_error)?;
        let is_directly_inside_opening_folder =
            is_regular_file && self.is_directly_inside_opening_folder(&canonical_path)?;
        let header = if is_regular_file {
            read_header(&canonical_path)?
        } else {
            Vec::new()
        };
        Ok(CopyInspection {
            canonical_path,
            is_regular_file,
            is_directly_inside_opening_folder,
            header,
        })
    }

    fn clear_execute_bits(&self, path: &Path) -> Result<(), FileOperationError> {
        clear_execute_bits_of(path)
    }

    fn mark_as_downloaded(&self, path: &Path) -> Result<(), FileOperationError> {
        mark_downloaded_of(path)
    }
}

/// The alternate stream where Windows keeps the zone of a file. Zone 3 is the internet, so Windows asks before
/// a marked program or script runs.
#[cfg(windows)]
const ZONE_IDENTIFIER_STREAM: &str = ":Zone.Identifier";
#[cfg(windows)]
const ZONE_IDENTIFIER_CONTENT: &str = "[ZoneTransfer]\r\nZoneId=3\r\n";

#[cfg(windows)]
fn mark_downloaded_of(path: &Path) -> Result<(), FileOperationError> {
    let mut stream = path.as_os_str().to_owned();
    stream.push(ZONE_IDENTIFIER_STREAM);
    fs::write(PathBuf::from(stream), ZONE_IDENTIFIER_CONTENT).map_err(map_io_error)
}

#[cfg(not(windows))]
fn mark_downloaded_of(_path: &Path) -> Result<(), FileOperationError> {
    Ok(())
}

/// The latest change of the folder or of a copy in it, so a copy that is still edited is kept.
fn last_change_in(
    folder: &Path,
    metadata: &fs::Metadata,
) -> Result<SystemTime, FileOperationError> {
    let mut latest = metadata.modified().map_err(map_io_error)?;
    if metadata.file_type().is_dir() {
        for copy in fs::read_dir(folder).map_err(map_io_error)? {
            let copied = copy
                .and_then(|copy| copy.metadata())
                .map_err(map_io_error)?;
            latest = latest.max(copied.modified().map_err(map_io_error)?);
        }
    }
    Ok(latest)
}

#[cfg(unix)]
fn private_directory_builder() -> fs::DirBuilder {
    let mut builder = fs::DirBuilder::new();
    builder.mode(PRIVATE_FOLDER_MODE);
    builder
}

/// Windows has no mode: the folder takes the permissions of the user cache it is in.
#[cfg(not(unix))]
fn private_directory_builder() -> fs::DirBuilder {
    fs::DirBuilder::new()
}

fn read_header(path: &Path) -> Result<Vec<u8>, FileOperationError> {
    let mut header = Vec::with_capacity(HEADER_PROBE_BYTES);
    File::open(path)
        .map_err(map_io_error)?
        .take(HEADER_PROBE_BYTES as u64)
        .read_to_end(&mut header)
        .map_err(map_io_error)?;
    Ok(header)
}

#[cfg(unix)]
fn clear_execute_bits_of(path: &Path) -> Result<(), FileOperationError> {
    let metadata = fs::metadata(path).map_err(map_io_error)?;
    let mut permissions = metadata.permissions();
    permissions.set_mode(permissions.mode() & !EXECUTE_BITS);
    fs::set_permissions(path, permissions).map_err(map_io_error)
}

#[cfg(not(unix))]
fn clear_execute_bits_of(_path: &Path) -> Result<(), FileOperationError> {
    Ok(())
}

fn map_io_error(error: io::Error) -> FileOperationError {
    match error.kind() {
        io::ErrorKind::NotFound => FileOperationError::NotFound,
        io::ErrorKind::PermissionDenied => FileOperationError::PermissionDenied,
        io::ErrorKind::AlreadyExists => FileOperationError::AlreadyExists,
        _ => FileOperationError::Unexpected(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opening_folders(directory: &tempfile::TempDir) -> StdOpeningFolders {
        StdOpeningFolders::new(directory.path().join("opened"))
    }

    #[test]
    fn a_new_folder_is_created_inside_the_root_and_listed_as_a_real_folder() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);

        let created = folders.create_private_folder().unwrap();
        let listed = folders.list_folders().unwrap();

        assert_eq!(created.parent(), Some(folders.root.as_path()));
        assert!(created.is_dir());
        assert_eq!(listed.len(), 1);
        assert!(listed[0].is_real_folder);
        assert!(is_opening_folder_name(&listed[0].name));
    }

    #[test]
    fn a_folder_counts_as_changed_when_its_copy_was_edited_later() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let copy = folders.create_private_folder().unwrap().join("notes.txt");
        let edited_at = SystemTime::now() + std::time::Duration::from_secs(3600);
        File::create(&copy)
            .unwrap()
            .set_modified(edited_at)
            .unwrap();

        let listed = folders.list_folders().unwrap();

        let difference = edited_at
            .duration_since(listed[0].modified_at)
            .unwrap_or_default();
        assert!(difference < std::time::Duration::from_secs(5));
    }

    #[test]
    fn a_missing_root_lists_nothing() {
        let directory = tempfile::tempdir().unwrap();

        assert!(
            opening_folders(&directory)
                .list_folders()
                .unwrap()
                .is_empty()
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_new_folder_is_private_to_its_owner() {
        let directory = tempfile::tempdir().unwrap();
        let created = opening_folders(&directory).create_private_folder().unwrap();

        let mode = fs::metadata(&created).unwrap().permissions().mode();

        assert_eq!(mode & 0o777, PRIVATE_FOLDER_MODE);
    }

    #[test]
    fn remove_folder_removes_only_the_named_folder() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let removed = folders.create_private_folder().unwrap();
        let kept = folders.create_private_folder().unwrap();
        fs::write(removed.join("copy.txt"), "x").unwrap();

        folders
            .remove_folder(removed.file_name().unwrap().to_str().unwrap())
            .unwrap();

        assert!(!removed.exists());
        assert!(kept.is_dir());
    }

    #[test]
    fn remove_folder_refuses_names_that_are_not_one_plain_folder() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        folders.create_private_folder().unwrap();

        for name in ["..", ".", "", "a/b"] {
            assert!(folders.remove_folder(name).is_err(), "name {name:?}");
        }
        assert!(folders.root.is_dir());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_in_the_root_is_listed_as_not_a_folder_and_its_target_survives_removal() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        fs::create_dir_all(&folders.root).unwrap();
        let target = directory.path().join("precious");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("keep.txt"), "keep").unwrap();
        let link_name = uuid::Uuid::new_v4().to_string();
        std::os::unix::fs::symlink(&target, folders.root.join(&link_name)).unwrap();

        let listed = folders.list_folders().unwrap();
        let link = listed.iter().find(|entry| entry.name == link_name).unwrap();

        assert!(!link.is_real_folder);
        assert!(folders.remove_folder(&link_name).is_err());
        assert_eq!(fs::read(target.join("keep.txt")).unwrap(), b"keep");
    }

    #[test]
    fn a_file_directly_inside_a_folder_of_the_root_is_inspected_as_a_copy() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let opening = folders.create_private_folder().unwrap();
        let copy = opening.join("notes.txt");
        fs::write(&copy, "hello world").unwrap();

        let inspection = folders.inspect_copy(&copy).unwrap();

        assert!(inspection.is_regular_file);
        assert!(inspection.is_directly_inside_opening_folder);
        assert_eq!(inspection.canonical_path, fs::canonicalize(&copy).unwrap());
        assert_eq!(inspection.header, b"hello wo");
    }

    #[test]
    fn a_file_outside_the_root_is_not_inside_an_opening_folder() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        folders.create_private_folder().unwrap();
        let outside = directory.path().join("notes.txt");
        fs::write(&outside, "hello").unwrap();

        let inspection = folders.inspect_copy(&outside).unwrap();

        assert!(inspection.is_regular_file);
        assert!(!inspection.is_directly_inside_opening_folder);
    }

    #[test]
    fn a_file_in_a_folder_with_another_name_is_not_inside_an_opening_folder() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let other = folders.root.join("documents");
        fs::create_dir_all(&other).unwrap();
        fs::write(other.join("notes.txt"), "hello").unwrap();

        let inspection = folders.inspect_copy(&other.join("notes.txt")).unwrap();

        assert!(!inspection.is_directly_inside_opening_folder);
    }

    #[test]
    fn a_file_in_a_subfolder_is_not_directly_inside_an_opening_folder() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let opening = folders.create_private_folder().unwrap();
        let nested = opening.join("nested");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("notes.txt"), "hello").unwrap();

        let inspection = folders.inspect_copy(&nested.join("notes.txt")).unwrap();

        assert!(!inspection.is_directly_inside_opening_folder);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_copy_is_not_a_regular_file() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let opening = folders.create_private_folder().unwrap();
        let target = directory.path().join("outside.txt");
        fs::write(&target, "hello").unwrap();
        let link = opening.join("linked.txt");
        std::os::unix::fs::symlink(&target, &link).unwrap();

        let inspection = folders.inspect_copy(&link).unwrap();

        assert!(!inspection.is_regular_file);
        assert!(!inspection.is_directly_inside_opening_folder);
    }

    #[test]
    fn a_missing_copy_is_not_found() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let opening = folders.create_private_folder().unwrap();

        assert_eq!(
            folders
                .inspect_copy(&opening.join("missing.txt"))
                .unwrap_err(),
            FileOperationError::NotFound
        );
    }

    #[cfg(unix)]
    #[test]
    fn clearing_the_execute_bits_keeps_the_other_bits() {
        let directory = tempfile::tempdir().unwrap();
        let folders = opening_folders(&directory);
        let opening = folders.create_private_folder().unwrap();
        let copy = opening.join("script-like.txt");
        fs::write(&copy, "x").unwrap();
        fs::set_permissions(&copy, fs::Permissions::from_mode(0o755)).unwrap();

        folders.clear_execute_bits(&copy).unwrap();

        assert_eq!(
            fs::metadata(&copy).unwrap().permissions().mode() & 0o777,
            0o644
        );
    }
}
