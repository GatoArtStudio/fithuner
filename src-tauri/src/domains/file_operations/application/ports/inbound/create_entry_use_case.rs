use crate::domains::file_operations::domain::{FileOperationError, NewEntryKind};
use crate::domains::shared_kernel::location::Location;

pub trait CreateEntryUseCase: Send + Sync {
    fn execute(
        &self,
        parent_directory: &Location,
        kind: NewEntryKind,
    ) -> Result<Location, FileOperationError>;
}
