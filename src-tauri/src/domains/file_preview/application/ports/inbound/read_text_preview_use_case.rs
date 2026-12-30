use crate::domains::file_preview::domain::{FilePreviewError, TextPreview};
use crate::domains::shared_kernel::location::Location;

pub trait ReadTextPreviewUseCase: Send + Sync {
    /// Returns `None` when the file does not look like text.
    fn execute(
        &self,
        path: &Location,
        max_bytes: u64,
    ) -> Result<Option<TextPreview>, FilePreviewError>;
}
