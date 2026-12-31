use crate::domains::file_preview::domain::FilePreviewError;
use crate::domains::shared_kernel::location::Location;

pub trait ReadImagePreviewUseCase: Send + Sync {
    /// The whole file, for a file on a server. Larger files answer `TooLarge`.
    fn execute(&self, path: &Location) -> Result<Vec<u8>, FilePreviewError>;
}
