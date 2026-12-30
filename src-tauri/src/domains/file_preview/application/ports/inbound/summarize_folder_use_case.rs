use crate::domains::file_preview::domain::{FilePreviewError, FolderSummary};
use crate::domains::shared_kernel::location::Location;

pub trait SummarizeFolderUseCase: Send + Sync {
    fn execute(&self, path: &Location) -> Result<FolderSummary, FilePreviewError>;
}
