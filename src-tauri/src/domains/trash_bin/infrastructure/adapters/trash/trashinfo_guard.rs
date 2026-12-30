use std::fmt;
use std::path::{Path, PathBuf};

use super::trash_item_containment::INFO_FOLDER_NAME;
use crate::domains::trash_bin::domain::TrashBinError;
const TRASH_INFO_HEADER_LINES: usize = 1;
const PATH_KEY: &str = "Path";

/// Reading a damaged `.trashinfo` file makes the `trash` crate panic, which would abort the app
/// (the release profile uses `panic = "abort"`). Each file is checked before the crate lists it.
pub fn ensure_trashinfo_files_readable() -> Result<(), TrashBinError> {
    // When no trash folder can be evaluated the crate's own listing reports the problem.
    let Ok(trash_folders) = trash::os_limited::trash_folders() else {
        return Ok(());
    };
    ensure_info_folders_readable(trash_folders)
}

fn ensure_info_folders_readable(
    trash_folders: impl IntoIterator<Item = PathBuf>,
) -> Result<(), TrashBinError> {
    for trash_folder in trash_folders {
        let Ok(info_entries) = std::fs::read_dir(trash_folder.join(INFO_FOLDER_NAME)) else {
            continue;
        };
        for info_entry in info_entries.flatten() {
            let info_path = info_entry.path();
            if !info_entry.file_type().is_ok_and(|kind| kind.is_file()) {
                continue;
            }
            // The crate skips unreadable files the same way, so they cannot crash it.
            let Ok(bytes) = std::fs::read(&info_path) else {
                continue;
            };
            let content = String::from_utf8_lossy(&bytes);
            if let Some(damage) = find_trashinfo_damage(&content) {
                return Err(TrashBinError::Unexpected(format!(
                    "the trash metadata file {} is malformed ({damage}), so the trash cannot be listed safely",
                    info_path.display()
                )));
            }
        }
    }
    Ok(())
}

#[derive(Debug, PartialEq, Eq)]
enum TrashinfoDamage {
    LineWithoutSeparator { line_number: usize },
    PathWithoutParent,
}

impl fmt::Display for TrashinfoDamage {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::LineWithoutSeparator { line_number } => {
                write!(formatter, "line {line_number} has no '=' separator")
            }
            Self::PathWithoutParent => {
                formatter.write_str("the Path entry does not name a file inside a folder")
            }
        }
    }
}

/// Mirrors the crate's parsing: the first line is skipped and every other line must hold a `=`,
/// and a `Path` value must have a parent folder.
fn find_trashinfo_damage(content: &str) -> Option<TrashinfoDamage> {
    for (index, line) in content.lines().enumerate().skip(TRASH_INFO_HEADER_LINES) {
        let mut parts = line.split('=');
        let key = parts.next().unwrap_or_default().trim();
        let Some(value) = parts.next() else {
            return Some(TrashinfoDamage::LineWithoutSeparator {
                line_number: index + 1,
            });
        };
        if key == PATH_KEY && path_has_no_parent(value.trim()) {
            return Some(TrashinfoDamage::PathWithoutParent);
        }
    }
    None
}

/// The crate percent-decodes each path segment before it asks for the parent, so the check does
/// the same. Only the decoded separators matter here.
fn path_has_no_parent(raw_path: &str) -> bool {
    let decoded: PathBuf = Path::new(raw_path)
        .iter()
        .map(|segment| percent_decode(&segment.to_string_lossy()))
        .collect();
    decoded.parent().is_none()
}

fn percent_decode(segment: &str) -> String {
    const ESCAPE_LENGTH: usize = 2;

    let mut decoded = String::with_capacity(segment.len());
    let mut rest = segment;
    while let Some(index) = rest.find('%') {
        decoded.push_str(&rest[..index]);
        let escaped_byte = rest
            .get(index + 1..index + 1 + ESCAPE_LENGTH)
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        match escaped_byte {
            Some(byte) => {
                decoded.push(char::from(byte));
                rest = &rest[index + 1 + ESCAPE_LENGTH..];
            }
            None => {
                decoded.push('%');
                rest = &rest[index + 1..];
            }
        }
    }
    decoded.push_str(rest);
    decoded
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = "[Trash Info]\n";

    #[test]
    fn accepts_a_well_formed_trashinfo_file() {
        let content =
            format!("{HEADER}Path=/home/user/a%20b.txt\nDeletionDate=2026-01-01T10:00:00\n");

        assert_eq!(find_trashinfo_damage(&content), None);
    }

    #[test]
    fn accepts_relative_paths_and_values_with_extra_equal_signs() {
        let content = format!("{HEADER}Path=docs/a.txt\nDeletionDate=2026-01-01T10:00:00=x\n");

        assert_eq!(find_trashinfo_damage(&content), None);
    }

    #[test]
    fn rejects_an_empty_line_after_the_header() {
        let content =
            format!("{HEADER}Path=/home/user/a.txt\n\nDeletionDate=2026-01-01T10:00:00\n");

        assert_eq!(
            find_trashinfo_damage(&content),
            Some(TrashinfoDamage::LineWithoutSeparator { line_number: 3 })
        );
    }

    #[test]
    fn rejects_a_line_without_a_separator() {
        let content = format!("{HEADER}Path\n");

        assert_eq!(
            find_trashinfo_damage(&content),
            Some(TrashinfoDamage::LineWithoutSeparator { line_number: 2 })
        );
    }

    #[test]
    fn ignores_the_header_line_even_when_it_has_no_separator() {
        let content = "garbage\nPath=/home/user/a.txt\n";

        assert_eq!(find_trashinfo_damage(content), None);
    }

    #[test]
    fn rejects_a_path_that_is_the_root_or_empty() {
        assert_eq!(
            find_trashinfo_damage(&format!("{HEADER}Path=/\n")),
            Some(TrashinfoDamage::PathWithoutParent)
        );
        assert_eq!(
            find_trashinfo_damage(&format!("{HEADER}Path=\n")),
            Some(TrashinfoDamage::PathWithoutParent)
        );
    }

    #[test]
    fn rejects_a_path_whose_encoded_separator_decodes_to_the_root() {
        assert_eq!(
            find_trashinfo_damage(&format!("{HEADER}Path=/%2F\n")),
            Some(TrashinfoDamage::PathWithoutParent)
        );
    }

    #[test]
    fn reads_damaged_files_in_info_folders_and_names_the_file() {
        let trash_folder = tempfile::tempdir().unwrap();
        let info_folder = trash_folder.path().join(INFO_FOLDER_NAME);
        std::fs::create_dir(&info_folder).unwrap();
        std::fs::write(
            info_folder.join("good.trashinfo"),
            format!("{HEADER}Path=/a\n"),
        )
        .unwrap();
        std::fs::write(info_folder.join("bad.trashinfo"), format!("{HEADER}Path\n")).unwrap();

        let result = ensure_info_folders_readable([trash_folder.path().to_path_buf()]);

        let Err(TrashBinError::Unexpected(message)) = result else {
            panic!("expected a damaged file to be reported, got {result:?}");
        };
        assert!(message.contains("bad.trashinfo"));
    }

    #[test]
    fn passes_when_all_files_are_well_formed_or_no_info_folder_exists() {
        let trash_folder = tempfile::tempdir().unwrap();
        let info_folder = trash_folder.path().join(INFO_FOLDER_NAME);
        std::fs::create_dir(&info_folder).unwrap();
        std::fs::write(
            info_folder.join("good.trashinfo"),
            format!("{HEADER}Path=/a\n"),
        )
        .unwrap();
        let missing_folder = tempfile::tempdir().unwrap();

        assert_eq!(
            ensure_info_folders_readable([
                trash_folder.path().to_path_buf(),
                missing_folder.path().join("never-created"),
            ]),
            Ok(())
        );
    }
}
