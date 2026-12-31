use std::path::Path;

use crate::domains::file_operations::domain::FileOperationError;

pub trait OpenDownloadedCopyUseCase: Send + Sync {
    /// Opens a copy made for opening. Refuses anything else and every program or script.
    fn execute(&self, path: &Path) -> Result<(), FileOperationError>;
}
