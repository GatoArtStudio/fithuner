use std::path::{Path, PathBuf};

use crate::domains::file_operations::domain::{
    CopyInspection, FileOperationError, OpeningFolderEntry,
};

/// The folder that holds copies opened from servers, and the disk checks around it.
pub trait OpeningFolderPort: Send + Sync {
    /// Creates a new empty folder that only the current user can read, and returns its path.
    fn create_private_folder(&self) -> Result<PathBuf, FileOperationError>;
    /// The direct children of the opening folder. Names that are not valid text are left out, as they
    /// cannot have been made here.
    fn list_folders(&self) -> Result<Vec<OpeningFolderEntry>, FileOperationError>;
    /// Removes one folder directly inside the opening folder, with everything in it, without following links.
    fn remove_folder(&self, name: &str) -> Result<(), FileOperationError>;
    /// Looks at a path without following a final link.
    fn inspect_copy(&self, path: &Path) -> Result<CopyInspection, FileOperationError>;
    /// Removes the execute permission bits. Does nothing where the system has none.
    fn clear_execute_bits(&self, path: &Path) -> Result<(), FileOperationError>;
    /// Marks a copy as downloaded from the internet, so the system warns before it runs. Windows only.
    fn mark_as_downloaded(&self, path: &Path) -> Result<(), FileOperationError>;
}
