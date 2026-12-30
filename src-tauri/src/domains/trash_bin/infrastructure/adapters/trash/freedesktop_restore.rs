use std::fs;
use std::path::Path;

use super::trash_item_containment::trashed_file_path;

/// The crate creates an empty placeholder at the original path and then renames the trashed item
/// over it. When the rename fails, that placeholder is removed so a retry is not reported as a
/// collision. The trashed item is never touched here.
pub fn restore_item(item: trash::TrashItem) -> Result<(), trash::Error> {
    let original_path = item.original_path();
    let trashed_path = trashed_file_path(Path::new(&item.id));
    let existed_before = fs::symlink_metadata(&original_path).is_ok();

    let result = trash::os_limited::restore_all([item]);
    let Err(error) = &result else {
        return result;
    };
    let collided = matches!(error, trash::Error::RestoreCollision { .. });
    if collided || existed_before {
        return result;
    }
    let Some(trashed_path) = trashed_path else {
        return result;
    };
    if let Err(cleanup_error) = remove_unfinished_restore_placeholder(&original_path, &trashed_path)
    {
        log::warn!(
            "Could not remove the unfinished restore at {}: {cleanup_error}",
            original_path.display()
        );
    }
    result
}

/// Removes the placeholder only when it is still empty and the trashed item is still there.
/// A directory is removed with `remove_dir`, never recursively.
fn remove_unfinished_restore_placeholder(
    original_path: &Path,
    trashed_path: &Path,
) -> std::io::Result<bool> {
    if !exists(trashed_path)? {
        return Ok(false);
    }
    let Some(metadata) = optional_metadata(original_path)? else {
        return Ok(false);
    };
    let file_type = metadata.file_type();
    if file_type.is_file() && metadata.len() == 0 {
        fs::remove_file(original_path)?;
        return Ok(true);
    }
    if file_type.is_dir() && fs::read_dir(original_path)?.next().is_none() {
        fs::remove_dir(original_path)?;
        return Ok(true);
    }
    Ok(false)
}

fn exists(path: &Path) -> std::io::Result<bool> {
    Ok(optional_metadata(path)?.is_some())
}

fn optional_metadata(path: &Path) -> std::io::Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => Ok(Some(metadata)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::symlink;
    use std::path::PathBuf;

    use super::*;

    struct Fixture {
        root: tempfile::TempDir,
    }

    impl Fixture {
        fn new() -> Self {
            Self {
                root: tempfile::tempdir().unwrap(),
            }
        }

        fn path(&self, name: &str) -> PathBuf {
            self.root.path().join(name)
        }
    }

    #[test]
    fn removes_an_empty_placeholder_file() {
        let fixture = Fixture::new();
        let original = fixture.path("original.txt");
        let trashed = fixture.path("trashed.txt");
        fs::write(&original, "").unwrap();
        fs::write(&trashed, "data").unwrap();

        assert!(remove_unfinished_restore_placeholder(&original, &trashed).unwrap());
        assert!(!original.exists());
    }

    #[test]
    fn keeps_a_non_empty_file() {
        let fixture = Fixture::new();
        let original = fixture.path("original.txt");
        let trashed = fixture.path("trashed.txt");
        fs::write(&original, "user data").unwrap();
        fs::write(&trashed, "data").unwrap();

        assert!(!remove_unfinished_restore_placeholder(&original, &trashed).unwrap());
        assert!(original.exists());
    }

    #[test]
    fn removes_an_empty_placeholder_directory() {
        let fixture = Fixture::new();
        let original = fixture.path("original");
        let trashed = fixture.path("trashed.txt");
        fs::create_dir(&original).unwrap();
        fs::write(&trashed, "data").unwrap();

        assert!(remove_unfinished_restore_placeholder(&original, &trashed).unwrap());
        assert!(!original.exists());
    }

    #[test]
    fn keeps_a_non_empty_directory() {
        let fixture = Fixture::new();
        let original = fixture.path("original");
        let trashed = fixture.path("trashed.txt");
        fs::create_dir(&original).unwrap();
        fs::write(original.join("child.txt"), "user data").unwrap();
        fs::write(&trashed, "data").unwrap();

        assert!(!remove_unfinished_restore_placeholder(&original, &trashed).unwrap());
        assert!(original.join("child.txt").exists());
    }

    #[test]
    fn keeps_the_placeholder_when_the_trashed_item_is_gone() {
        let fixture = Fixture::new();
        let original = fixture.path("original.txt");
        let trashed = fixture.path("missing.txt");
        fs::write(&original, "").unwrap();

        assert!(!remove_unfinished_restore_placeholder(&original, &trashed).unwrap());
        assert!(original.exists());
    }

    #[test]
    fn restores_a_symlink_to_a_directory_and_removes_the_failed_placeholder() {
        let fixture = Fixture::new();
        let trash_folder = fixture.path("trash");
        let info_folder = trash_folder.join("info");
        let files_folder = trash_folder.join("files");
        let target_directory = fixture.path("target");
        let original_parent = fixture.path("documents");
        fs::create_dir_all(&info_folder).unwrap();
        fs::create_dir_all(&files_folder).unwrap();
        fs::create_dir_all(&target_directory).unwrap();
        fs::create_dir_all(&original_parent).unwrap();
        let info = info_folder.join("linked.trashinfo");
        fs::write(&info, "[Trash Info]\n").unwrap();
        symlink(&target_directory, files_folder.join("linked")).unwrap();
        let item = trash::TrashItem {
            id: info.into(),
            name: "linked".into(),
            original_parent: original_parent.clone(),
            time_deleted: 0,
        };

        let result = restore_item(item);

        assert!(result.is_err());
        assert!(!original_parent.join("linked").exists());
        assert!(fs::symlink_metadata(files_folder.join("linked")).is_ok());
    }

    #[test]
    fn a_collision_leaves_the_existing_file_alone() {
        let fixture = Fixture::new();
        let trash_folder = fixture.path("trash");
        let info_folder = trash_folder.join("info");
        let files_folder = trash_folder.join("files");
        let original_parent = fixture.path("documents");
        fs::create_dir_all(&info_folder).unwrap();
        fs::create_dir_all(&files_folder).unwrap();
        fs::create_dir_all(&original_parent).unwrap();
        let info = info_folder.join("a.trashinfo");
        fs::write(&info, "[Trash Info]\n").unwrap();
        fs::write(files_folder.join("a"), "trashed").unwrap();
        fs::write(original_parent.join("a"), "").unwrap();
        let item = trash::TrashItem {
            id: info.into(),
            name: "a".into(),
            original_parent: original_parent.clone(),
            time_deleted: 0,
        };

        let result = restore_item(item);

        assert!(matches!(result, Err(trash::Error::RestoreCollision { .. })));
        assert!(original_parent.join("a").exists());
        assert!(files_folder.join("a").exists());
    }
}
