use std::path::PathBuf;

use crate::domains::file_operations::domain::FileOperationError;

pub trait PrepareOpeningFolderUseCase: Send + Sync {
    fn execute(&self) -> Result<PathBuf, FileOperationError>;
}
