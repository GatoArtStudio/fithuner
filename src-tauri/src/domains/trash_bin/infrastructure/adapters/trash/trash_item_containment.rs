use std::fs;
use std::path::{Path, PathBuf};

pub const INFO_FOLDER_NAME: &str = "info";
const FILES_FOLDER_NAME: &str = "files";
const TRASH_INFO_EXTENSION: &str = "trashinfo";
const CURRENT_FOLDER_NAME: &str = ".";
const PARENT_FOLDER_NAME: &str = "..";

/// The trash crate purges and restores `<trash>/files/<stem of the info file>`. A trash folder on
/// an external drive is attacker controlled, so an item is only acted on when its folders and
/// its name cannot lead outside the trash. The trash folder itself may be a symlink.
pub fn is_contained_in_its_trash(info_path: &Path) -> bool {
    let Some(info_folder) = info_path.parent() else {
        return false;
    };
    let Some(trash_folder) = info_folder.parent() else {
        return false;
    };
    has_trashinfo_name(info_path)
        && info_folder
            .file_name()
            .is_some_and(|name| name == INFO_FOLDER_NAME)
        && is_regular_file(info_path)
        && is_real_directory(info_folder)
        && is_real_directory(&trash_folder.join(FILES_FOLDER_NAME))
}

/// The file the crate restores or purges for this info file, as the crate computes it.
pub fn trashed_file_path(info_path: &Path) -> Option<PathBuf> {
    let trash_folder = info_path.parent()?.parent()?;
    Some(
        trash_folder
            .join(FILES_FOLDER_NAME)
            .join(info_path.file_stem()?),
    )
}

pub fn retain_contained_items(items: Vec<trash::TrashItem>) -> Vec<trash::TrashItem> {
    items
        .into_iter()
        .filter(|item| {
            let info_path = Path::new(&item.id);
            let contained = is_contained_in_its_trash(info_path);
            if !contained {
                log::warn!(
                    "Ignoring a trash item outside a valid trash folder: {}",
                    info_path.display()
                );
            }
            contained
        })
        .collect()
}

fn has_trashinfo_name(info_path: &Path) -> bool {
    let extension_is_trashinfo = info_path
        .extension()
        .is_some_and(|extension| extension == TRASH_INFO_EXTENSION);
    let stem_is_a_normal_name = info_path.file_stem().is_some_and(|stem| {
        !stem.is_empty() && stem != CURRENT_FOLDER_NAME && stem != PARENT_FOLDER_NAME
    });
    extension_is_trashinfo && stem_is_a_normal_name
}

fn is_regular_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_file())
}

fn is_real_directory(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_dir())
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::symlink;

    use super::*;

    struct TrashFixture {
        root: tempfile::TempDir,
    }

    impl TrashFixture {
        fn new() -> Self {
            let root = tempfile::tempdir().unwrap();
            fs::create_dir(root.path().join(INFO_FOLDER_NAME)).unwrap();
            fs::create_dir(root.path().join(FILES_FOLDER_NAME)).unwrap();
            Self { root }
        }

        fn info_file(&self, name: &str) -> PathBuf {
            let path = self.root.path().join(INFO_FOLDER_NAME).join(name);
            fs::write(&path, "[Trash Info]\nPath=/a\n").unwrap();
            path
        }
    }

    #[test]
    fn accepts_a_normal_item() {
        let fixture = TrashFixture::new();
        let info = fixture.info_file("a.trashinfo");

        assert!(is_contained_in_its_trash(&info));
    }

    #[test]
    fn accepts_an_item_when_the_trash_root_is_a_symlink() {
        let fixture = TrashFixture::new();
        let real_trash = fixture.root.path().join("real");
        fs::create_dir_all(real_trash.join(INFO_FOLDER_NAME)).unwrap();
        fs::create_dir(real_trash.join(FILES_FOLDER_NAME)).unwrap();
        fs::write(
            real_trash.join(INFO_FOLDER_NAME).join("a.trashinfo"),
            "[Trash Info]\n",
        )
        .unwrap();
        let link = fixture.root.path().join("link");
        symlink(&real_trash, &link).unwrap();

        assert!(is_contained_in_its_trash(
            &link.join(INFO_FOLDER_NAME).join("a.trashinfo")
        ));
    }

    #[test]
    fn rejects_a_files_folder_that_is_a_symlink() {
        let fixture = TrashFixture::new();
        let info = fixture.info_file("a.trashinfo");
        let elsewhere = fixture.root.path().join("elsewhere");
        fs::create_dir(&elsewhere).unwrap();
        fs::remove_dir(fixture.root.path().join(FILES_FOLDER_NAME)).unwrap();
        symlink(&elsewhere, fixture.root.path().join(FILES_FOLDER_NAME)).unwrap();

        assert!(!is_contained_in_its_trash(&info));
    }

    #[test]
    fn rejects_an_info_folder_that_is_a_symlink() {
        let fixture = TrashFixture::new();
        let elsewhere = fixture.root.path().join("elsewhere");
        fs::create_dir(&elsewhere).unwrap();
        fs::write(elsewhere.join("a.trashinfo"), "[Trash Info]\n").unwrap();
        fs::remove_dir(fixture.root.path().join(INFO_FOLDER_NAME)).unwrap();
        symlink(&elsewhere, fixture.root.path().join(INFO_FOLDER_NAME)).unwrap();

        assert!(!is_contained_in_its_trash(
            &fixture
                .root
                .path()
                .join(INFO_FOLDER_NAME)
                .join("a.trashinfo")
        ));
    }

    #[test]
    fn rejects_the_names_that_would_purge_the_whole_trash_folder() {
        let fixture = TrashFixture::new();
        let dot = fixture.info_file("..trashinfo");
        let dot_dot = fixture.info_file("...trashinfo");

        assert!(!is_contained_in_its_trash(&dot));
        assert!(!is_contained_in_its_trash(&dot_dot));
    }

    #[test]
    fn rejects_a_file_without_the_trashinfo_extension() {
        let fixture = TrashFixture::new();
        let info = fixture.info_file("a.txt");

        assert!(!is_contained_in_its_trash(&info));
    }

    #[test]
    fn rejects_an_info_file_that_is_a_symlink() {
        let fixture = TrashFixture::new();
        let target = fixture.root.path().join("target.txt");
        fs::write(&target, "x").unwrap();
        let info = fixture
            .root
            .path()
            .join(INFO_FOLDER_NAME)
            .join("a.trashinfo");
        symlink(&target, &info).unwrap();

        assert!(!is_contained_in_its_trash(&info));
    }

    #[test]
    fn names_the_trashed_file_the_way_the_crate_does() {
        let info = Path::new("/trash/info/a.trashinfo");

        assert_eq!(
            trashed_file_path(info),
            Some(PathBuf::from("/trash").join("files").join("a"))
        );
    }

    #[test]
    fn keeps_only_the_contained_items_of_a_listing() {
        let fixture = TrashFixture::new();
        let good = fixture.info_file("good.trashinfo");
        let bad = fixture.info_file("...trashinfo");
        let item = |id: &Path| trash::TrashItem {
            id: id.into(),
            name: "x".into(),
            original_parent: PathBuf::from("documents"),
            time_deleted: 1,
        };

        let kept = retain_contained_items(vec![item(&good), item(&bad)]);

        assert_eq!(kept.len(), 1);
        assert_eq!(Path::new(&kept[0].id), good.as_path());
    }
}
