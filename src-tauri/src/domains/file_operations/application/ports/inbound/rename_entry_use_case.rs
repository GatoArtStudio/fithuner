use crate::domains::file_operations::domain::FileOperationError;
use crate::domains::shared_kernel::location::Location;

pub trait RenameEntryUseCase: Send + Sync {
    fn execute(&self, path: &Location, new_name: &str) -> Result<Location, FileOperationError>;
}
