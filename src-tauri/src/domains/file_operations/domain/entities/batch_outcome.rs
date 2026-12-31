use crate::domains::file_operations::domain::FileOperationError;
use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct BatchOutcome {
    pub succeeded: Vec<Location>,
    pub failed: Vec<(Location, FileOperationError)>,
}
