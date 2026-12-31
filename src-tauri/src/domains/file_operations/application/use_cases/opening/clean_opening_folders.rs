use std::sync::Arc;

use crate::domains::file_operations::application::ports::{
    CleanOpeningFoldersUseCase, ClockPort, OpeningFolderPort,
};
use crate::domains::file_operations::domain::{FileOperationError, should_remove};

pub struct CleanOpeningFolders {
    folders: Arc<dyn OpeningFolderPort>,
    clock: Arc<dyn ClockPort>,
}

impl CleanOpeningFolders {
    pub fn new(folders: Arc<dyn OpeningFolderPort>, clock: Arc<dyn ClockPort>) -> Self {
        Self { folders, clock }
    }
}

impl CleanOpeningFoldersUseCase for CleanOpeningFolders {
    fn execute(&self) -> Result<(), FileOperationError> {
        let now = self.clock.now();
        let mut first_error = None;
        for entry in self.folders.list_folders()? {
            if !should_remove(&entry, now) {
                continue;
            }
            if let Err(error) = self.folders.remove_folder(&entry.name) {
                first_error.get_or_insert(error);
            }
        }
        first_error.map_or(Ok(()), Err)
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::time::{Duration, SystemTime};

    use super::*;
    use crate::domains::file_operations::application::use_cases::opening::fake_opening_folders::{
        FakeOpeningFolders, FixedClock,
    };
    use crate::domains::file_operations::domain::{CopyInspection, OpeningFolderEntry};

    const OLD_UUID: &str = "3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5f";
    const RECENT_UUID: &str = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const LINK_UUID: &str = "11111111-2222-4333-8444-555555555555";
    const OLD_OTHER_NAME: &str = "documents";
    const OLD_AGE: Duration = Duration::from_secs(30 * 24 * 60 * 60);

    fn entry(
        name: &str,
        is_real_folder: bool,
        age: Duration,
        now: SystemTime,
    ) -> OpeningFolderEntry {
        OpeningFolderEntry {
            name: name.to_owned(),
            is_real_folder,
            modified_at: now - age,
        }
    }

    fn clean(
        folders: Vec<OpeningFolderEntry>,
        now: SystemTime,
    ) -> (Arc<FakeOpeningFolders>, Result<(), FileOperationError>) {
        let folders = Arc::new(FakeOpeningFolders::with_folders(folders));
        let result = CleanOpeningFolders::new(folders.clone(), Arc::new(FixedClock(now))).execute();
        (folders, result)
    }

    #[test]
    fn removes_only_the_old_folder_and_keeps_the_recent_link_and_other_names() {
        let now = SystemTime::now();
        let old_age = OLD_AGE;
        let (folders, result) = clean(
            vec![
                entry(OLD_UUID, true, old_age, now),
                entry(RECENT_UUID, true, Duration::from_secs(3600), now),
                entry(LINK_UUID, false, old_age, now),
                entry(OLD_OTHER_NAME, true, old_age, now),
            ],
            now,
        );

        assert_eq!(result, Ok(()));
        assert_eq!(folders.removed_names(), vec![OLD_UUID.to_owned()]);
    }

    #[test]
    fn nothing_is_removed_when_no_folder_is_old() {
        let now = SystemTime::now();
        let (folders, result) = clean(
            vec![entry(RECENT_UUID, true, Duration::from_secs(5), now)],
            now,
        );

        assert_eq!(result, Ok(()));
        assert!(folders.removed_names().is_empty());
    }

    #[test]
    fn a_failed_removal_does_not_stop_the_other_old_folders() {
        let now = SystemTime::now();
        let old_age = OLD_AGE;
        let other_old = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
        let folders = Arc::new(
            FakeOpeningFolders::with_folders(vec![
                entry(OLD_UUID, true, old_age, now),
                entry(other_old, true, old_age, now),
            ])
            .failing_removal_of(OLD_UUID),
        );

        let result = CleanOpeningFolders::new(folders.clone(), Arc::new(FixedClock(now))).execute();

        assert_eq!(result, Err(FileOperationError::PermissionDenied));
        assert_eq!(folders.removed_names(), vec![other_old.to_owned()]);
    }

    #[test]
    fn a_listing_failure_is_reported() {
        struct Broken;
        impl OpeningFolderPort for Broken {
            fn create_private_folder(&self) -> Result<PathBuf, FileOperationError> {
                unreachable!("cleanup never creates folders")
            }
            fn list_folders(&self) -> Result<Vec<OpeningFolderEntry>, FileOperationError> {
                Err(FileOperationError::PermissionDenied)
            }
            fn remove_folder(&self, _name: &str) -> Result<(), FileOperationError> {
                unreachable!("nothing is listed, so nothing is removed")
            }
            fn inspect_copy(&self, _path: &Path) -> Result<CopyInspection, FileOperationError> {
                unreachable!("cleanup never inspects copies")
            }
            fn clear_execute_bits(&self, _path: &Path) -> Result<(), FileOperationError> {
                unreachable!("cleanup never changes permissions")
            }

            fn mark_as_downloaded(&self, _path: &Path) -> Result<(), FileOperationError> {
                unreachable!("cleanup never marks copies")
            }
        }

        let result =
            CleanOpeningFolders::new(Arc::new(Broken), Arc::new(FixedClock(SystemTime::now())))
                .execute();

        assert_eq!(result, Err(FileOperationError::PermissionDenied));
    }
}
