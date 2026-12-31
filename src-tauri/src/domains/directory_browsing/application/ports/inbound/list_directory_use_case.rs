use crate::domains::directory_browsing::domain::{DirectoryListing, FileSystemError};
use crate::domains::shared_kernel::location::Location;

pub trait ListDirectoryUseCase: Send + Sync {
    fn execute(
        &self,
        requested_path: Option<Location>,
    ) -> Result<DirectoryListing, FileSystemError>;
}
