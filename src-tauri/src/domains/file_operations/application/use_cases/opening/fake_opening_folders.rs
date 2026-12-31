use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use crate::domains::file_operations::application::ports::{ClockPort, OpeningFolderPort};
use crate::domains::file_operations::domain::{
    CopyInspection, FileOperationError, OpeningFolderEntry,
};

#[derive(Default)]
struct FakeState {
    fail_to_create: bool,
    created: Vec<PathBuf>,
    folders: Vec<OpeningFolderEntry>,
    failing_removals: BTreeSet<String>,
    removed: Vec<String>,
    copies: BTreeMap<PathBuf, CopyInspection>,
    cleared: Vec<PathBuf>,
    fail_to_mark: bool,
    marked: Vec<PathBuf>,
}

/// An in-memory opening folder. Copies are described by the test, as the disk would describe them.
#[derive(Default)]
pub struct FakeOpeningFolders {
    state: Mutex<FakeState>,
}

impl FakeOpeningFolders {
    pub fn failing_to_create() -> Self {
        Self {
            state: Mutex::new(FakeState {
                fail_to_create: true,
                ..FakeState::default()
            }),
        }
    }

    pub fn with_folders(folders: Vec<OpeningFolderEntry>) -> Self {
        Self {
            state: Mutex::new(FakeState {
                folders,
                ..FakeState::default()
            }),
        }
    }

    pub fn failing_removal_of(self, name: &str) -> Self {
        self.lock().failing_removals.insert(name.to_owned());
        self
    }

    pub fn failing_to_mark(self) -> Self {
        self.lock().fail_to_mark = true;
        self
    }

    pub fn marked_paths(&self) -> Vec<PathBuf> {
        self.lock().marked.clone()
    }

    pub fn created_folders(&self) -> Vec<PathBuf> {
        self.lock().created.clone()
    }

    pub fn removed_names(&self) -> Vec<String> {
        self.lock().removed.clone()
    }

    pub fn cleared_paths(&self) -> Vec<PathBuf> {
        self.lock().cleared.clone()
    }

    /// A regular file directly inside an opening folder.
    pub fn add_copy(&self, path: PathBuf, header: &[u8], is_directly_inside: bool) {
        self.insert_copy(path, header, true, is_directly_inside);
    }

    /// A link, a folder or a special file at the path.
    pub fn add_copy_that_is_not_a_regular_file(&self, path: PathBuf) {
        self.insert_copy(path, b"", false, true);
    }

    /// A regular file that is not inside an opening folder.
    pub fn add_copy_outside_opening_folders(&self, path: PathBuf, header: &[u8]) {
        self.insert_copy(path, header, true, false);
    }

    fn insert_copy(
        &self,
        path: PathBuf,
        header: &[u8],
        is_regular_file: bool,
        is_directly_inside: bool,
    ) {
        self.lock().copies.insert(
            path.clone(),
            CopyInspection {
                canonical_path: path,
                is_regular_file,
                is_directly_inside_opening_folder: is_directly_inside,
                header: header.to_vec(),
            },
        );
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, FakeState> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

impl OpeningFolderPort for FakeOpeningFolders {
    fn create_private_folder(&self) -> Result<PathBuf, FileOperationError> {
        let mut state = self.lock();
        if state.fail_to_create {
            return Err(FileOperationError::Unexpected("disk full".to_owned()));
        }
        let path = PathBuf::from(format!("/opening/folder-{}", state.created.len()));
        state.created.push(path.clone());
        Ok(path)
    }

    fn list_folders(&self) -> Result<Vec<OpeningFolderEntry>, FileOperationError> {
        Ok(self.lock().folders.clone())
    }

    fn remove_folder(&self, name: &str) -> Result<(), FileOperationError> {
        let mut state = self.lock();
        if state.failing_removals.contains(name) {
            return Err(FileOperationError::PermissionDenied);
        }
        state.removed.push(name.to_owned());
        Ok(())
    }

    fn inspect_copy(&self, path: &Path) -> Result<CopyInspection, FileOperationError> {
        self.lock()
            .copies
            .get(path)
            .cloned()
            .ok_or(FileOperationError::NotFound)
    }

    fn clear_execute_bits(&self, path: &Path) -> Result<(), FileOperationError> {
        self.lock().cleared.push(path.to_path_buf());
        Ok(())
    }

    fn mark_as_downloaded(&self, path: &Path) -> Result<(), FileOperationError> {
        let mut state = self.lock();
        if state.fail_to_mark {
            return Err(FileOperationError::Unexpected("denied".to_owned()));
        }
        state.marked.push(path.to_path_buf());
        Ok(())
    }
}

pub struct FixedClock(pub SystemTime);

impl ClockPort for FixedClock {
    fn now(&self) -> SystemTime {
        self.0
    }
}
