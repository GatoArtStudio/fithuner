use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::domains::file_operations::application::ports::{
    EntryWriterPort, FileOpenerPort, TrashPort,
};
use crate::domains::file_operations::domain::FileOperationError;
use crate::domains::shared_kernel::location::Location;

#[derive(Default)]
pub struct InMemoryEntries {
    paths: Mutex<BTreeSet<PathBuf>>,
    trashed: Mutex<BTreeSet<PathBuf>>,
    opened: Mutex<Vec<PathBuf>>,
}

impl InMemoryEntries {
    pub fn with_entries(paths: &[&str]) -> Self {
        Self {
            paths: Mutex::new(paths.iter().map(PathBuf::from).collect()),
            trashed: Mutex::default(),
            opened: Mutex::default(),
        }
    }

    pub fn contains(&self, path: &str) -> bool {
        self.paths.lock().unwrap().contains(Path::new(path))
    }

    pub fn create_back(&self, path: &str) {
        self.paths.lock().unwrap().insert(PathBuf::from(path));
    }

    pub fn opened_paths(&self) -> Vec<PathBuf> {
        self.opened.lock().unwrap().clone()
    }
}

fn local_path(location: &Location) -> Result<&Path, FileOperationError> {
    location
        .as_local()
        .ok_or_else(|| FileOperationError::Unexpected("Remote folders are not available".into()))
}

impl EntryWriterPort for InMemoryEntries {
    fn entry_exists(&self, path: &Location) -> Result<bool, FileOperationError> {
        Ok(self.paths.lock().unwrap().contains(local_path(path)?))
    }

    fn list_entry_names(&self, directory: &Location) -> Result<Vec<String>, FileOperationError> {
        let directory = local_path(directory)?;
        Ok(self
            .paths
            .lock()
            .unwrap()
            .iter()
            .filter(|path| path.parent() == Some(directory))
            .filter_map(|path| path.file_name()?.to_str().map(str::to_owned))
            .collect())
    }

    fn create_file(&self, path: &Location) -> Result<(), FileOperationError> {
        self.paths
            .lock()
            .unwrap()
            .insert(local_path(path)?.to_path_buf());
        Ok(())
    }

    fn create_directory(&self, path: &Location) -> Result<(), FileOperationError> {
        self.create_file(path)
    }

    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileOperationError> {
        let (from, to) = (local_path(from)?, local_path(to)?);
        let mut paths = self.paths.lock().unwrap();
        if !paths.remove(from) {
            return Err(FileOperationError::NotFound);
        }
        paths.insert(to.to_path_buf());
        Ok(())
    }

    fn delete_permanently(&self, path: &Location) -> Result<(), FileOperationError> {
        if self.paths.lock().unwrap().remove(local_path(path)?) {
            Ok(())
        } else {
            Err(FileOperationError::NotFound)
        }
    }
}

impl TrashPort for InMemoryEntries {
    fn move_to_trash(&self, path: &Path) -> Result<(), FileOperationError> {
        self.delete_permanently(&Location::from(path.to_path_buf()))?;
        self.trashed.lock().unwrap().insert(path.to_path_buf());
        Ok(())
    }

    fn restore(&self, path: &Path) -> Result<(), FileOperationError> {
        if !self.trashed.lock().unwrap().contains(path) {
            return Err(FileOperationError::NotFound);
        }
        if self.paths.lock().unwrap().contains(path) {
            return Err(FileOperationError::AlreadyExists);
        }
        self.trashed.lock().unwrap().remove(path);
        self.paths.lock().unwrap().insert(path.to_path_buf());
        Ok(())
    }
}

impl FileOpenerPort for InMemoryEntries {
    fn open_with_default_application(&self, path: &Path) -> Result<(), FileOperationError> {
        self.opened.lock().unwrap().push(path.to_path_buf());
        Ok(())
    }
}
