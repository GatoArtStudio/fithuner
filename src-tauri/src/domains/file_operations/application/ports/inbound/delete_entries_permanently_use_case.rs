use crate::domains::file_operations::domain::BatchOutcome;
use crate::domains::shared_kernel::location::Location;

pub trait DeleteEntriesPermanentlyUseCase: Send + Sync {
    fn execute(&self, paths: Vec<Location>) -> BatchOutcome;
}
