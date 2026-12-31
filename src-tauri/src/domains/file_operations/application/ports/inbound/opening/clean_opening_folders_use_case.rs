use crate::domains::file_operations::domain::FileOperationError;

pub trait CleanOpeningFoldersUseCase: Send + Sync {
    /// Removes the opening folders that are too old. Every old folder is tried, even after a failure.
    fn execute(&self) -> Result<(), FileOperationError>;
}
