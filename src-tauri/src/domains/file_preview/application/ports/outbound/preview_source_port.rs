use crate::domains::file_preview::domain::{
    FileHead, FilePreviewError, FolderSummary, FolderWalkLimits,
};
use crate::domains::shared_kernel::location::Location;

pub trait PreviewSourcePort: Send + Sync {
    fn read_head(&self, path: &Location, limit_bytes: u64) -> Result<FileHead, FilePreviewError>;
    fn walk_folder(
        &self,
        path: &Location,
        limits: &FolderWalkLimits,
    ) -> Result<FolderSummary, FilePreviewError>;
}
