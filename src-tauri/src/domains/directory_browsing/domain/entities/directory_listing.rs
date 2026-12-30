use super::FileEntry;
use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DirectoryListing {
    pub path: Location,
    pub parent_path: Option<Location>,
    pub entries: Vec<FileEntry>,
}
