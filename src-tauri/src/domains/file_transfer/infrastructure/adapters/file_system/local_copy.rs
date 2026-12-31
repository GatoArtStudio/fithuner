//! Local file steps shared by the local and the remote transfer adapters: partial files, copied
//! permissions and the final rename. A copy is written beside its target and renamed only when complete.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use crate::domains::file_transfer::domain::FileTransferError;

pub const PARTIAL_FILE_MARKER: &str = ".fithuner-part-";
const RANDOM_SUFFIX_LENGTH: usize = 8;
/// Only owner, group and others may be copied. Setuid, setgid and the sticky bit never are.
const COPIED_PERMISSION_BITS: u32 = 0o777;
/// The mode of a download while it is written: nobody but its owner can read it.
#[cfg(unix)]
const PRIVATE_PARTIAL_MODE: u32 = 0o600;

/// The longest file name most systems accept, in bytes.
pub const MAX_NAME_BYTES: usize = 255;

/// A random suffix from the uuid generator, so two copies of the same name never share a partial file.
pub fn random_suffix() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..RANDOM_SUFFIX_LENGTH].to_owned()
}

/// `name` followed by `suffix`, with the start of `name` shortened at a character boundary when the
/// whole does not fit in `MAX_NAME_BYTES`. The suffix is always kept whole.
pub fn name_with_suffix(name: &str, suffix: &str) -> String {
    let room = MAX_NAME_BYTES.saturating_sub(suffix.len());
    let mut kept_end = name.len().min(room);
    while !name.is_char_boundary(kept_end) {
        kept_end -= 1;
    }
    format!("{}{suffix}", &name[..kept_end])
}

/// `<name>.fithuner-part-<random>` beside the target.
pub fn partial_path_for(target: &Path) -> PathBuf {
    let name = target
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let suffix = format!("{PARTIAL_FILE_MARKER}{}", random_suffix());
    target.with_file_name(name_with_suffix(&name, &suffix))
}

/// Creates the partial file and fails if the path is taken, so a partial file is never overwritten.
pub fn create_partial_file(path: &Path) -> io::Result<File> {
    OpenOptions::new().write(true).create_new(true).open(path)
}

/// Creates the partial file of a download. On unix only its owner can read or write it until the copy is finished.
pub fn create_private_partial_file(path: &Path) -> io::Result<File> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(PRIVATE_PARTIAL_MODE)
            .open(path)
    }
    #[cfg(not(unix))]
    {
        create_partial_file(path)
    }
}

pub fn copied_mode(mode: u32) -> u32 {
    mode & COPIED_PERMISSION_BITS
}

/// The permission bits of a local source that may be copied, when the platform has them.
pub fn local_permission_mode(metadata: &fs::Metadata) -> Option<u32> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        Some(copied_mode(metadata.permissions().mode()))
    }
    #[cfg(not(unix))]
    {
        let _ = metadata;
        None
    }
}

/// Applies the bits a server reported to a local file. Platforms without permission bits ignore them.
pub fn apply_copied_mode(path: &Path, mode: Option<u32>) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        match mode {
            Some(mode) => fs::set_permissions(path, fs::Permissions::from_mode(copied_mode(mode))),
            None => Ok(()),
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (path, mode);
        Ok(())
    }
}

/// The modified time of a local file in milliseconds since the Unix epoch, when the platform reports one.
pub fn modified_millis(metadata: &fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()
        .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
        .and_then(|elapsed| u64::try_from(elapsed.as_millis()).ok())
}

/// Copies the modified time, so a copy keeps the date of its source.
pub fn set_modified_millis(file: &File, millis: u64) -> io::Result<()> {
    file.set_modified(UNIX_EPOCH + Duration::from_millis(millis))
}

/// Renames a complete partial file onto the target.
pub fn commit_partial(partial: &Path, target: &Path) -> Result<(), FileTransferError> {
    fs::rename(partial, target).map_err(map_io_error)
}

pub fn map_io_error(error: io::Error) -> FileTransferError {
    match error.kind() {
        io::ErrorKind::NotFound => FileTransferError::NotFound,
        io::ErrorKind::PermissionDenied => FileTransferError::PermissionDenied,
        io::ErrorKind::AlreadyExists => FileTransferError::AlreadyExists,
        io::ErrorKind::CrossesDevices => FileTransferError::CrossesDevices,
        _ => FileTransferError::Unexpected(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_only_the_permission_bits_that_are_safe() {
        assert_eq!(copied_mode(0o4755), 0o755);
        assert_eq!(copied_mode(0o2775), 0o775);
        assert_eq!(copied_mode(0o1777), 0o777);
        assert_eq!(copied_mode(0o644), 0o644);
    }

    #[test]
    fn partial_names_are_random_and_beside_the_target() {
        let target = Path::new("/tmp/folder/report.pdf");

        let first = partial_path_for(target);
        let second = partial_path_for(target);

        assert_ne!(first, second);
        assert_eq!(first.parent(), target.parent());
        assert!(
            first
                .to_string_lossy()
                .contains("report.pdf.fithuner-part-")
        );
    }

    #[test]
    fn a_partial_file_is_never_overwritten() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("taken.part");
        fs::write(&path, "keep").unwrap();

        assert!(create_partial_file(&path).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "keep");
    }

    #[cfg(unix)]
    #[test]
    fn a_download_partial_file_is_only_for_its_owner() {
        use std::os::unix::fs::PermissionsExt;

        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("download.part");

        create_private_partial_file(&path).unwrap();

        let mode = fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    #[test]
    fn a_long_name_keeps_its_suffix_within_the_name_limit() {
        let name = "a".repeat(250);
        let suffix = format!("{PARTIAL_FILE_MARKER}{}", random_suffix());

        let shortened = name_with_suffix(&name, &suffix);

        assert!(shortened.len() <= MAX_NAME_BYTES);
        assert!(shortened.ends_with(&suffix));
    }

    #[test]
    fn a_long_name_of_multi_byte_characters_is_cut_at_a_character_boundary() {
        let name = "\u{e9}".repeat(125);
        let suffix = format!("{PARTIAL_FILE_MARKER}{}", random_suffix());

        let shortened = name_with_suffix(&name, &suffix);

        assert!(shortened.len() <= MAX_NAME_BYTES);
        assert!(shortened.ends_with(&suffix));
        assert!(shortened.starts_with('\u{e9}'));
    }

    #[test]
    fn a_short_name_is_kept_whole() {
        assert_eq!(name_with_suffix("report.pdf", ".x"), "report.pdf.x");
    }
}
