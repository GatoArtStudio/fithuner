use crate::domains::directory_browsing::domain::{FileEntry, FileSystemError};
use crate::domains::shared_kernel::location::Location;

pub trait FileSystemPort: Send + Sync {
    fn read_directory(&self, path: &Location) -> Result<Vec<FileEntry>, FileSystemError>;
    fn home_directory(&self) -> Option<Location>;
}
