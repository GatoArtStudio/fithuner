use std::sync::Arc;

use crate::domains::file_preview::application::ports::{
    PreviewSourcePort, ReadImagePreviewUseCase,
};
use crate::domains::file_preview::domain::FilePreviewError;
use crate::domains::shared_kernel::location::Location;

const IMAGE_PREVIEW_LIMIT_BYTES: u64 = 20 * 1024 * 1024;
const LOCAL_IMAGE_MESSAGE: &str = "Image previews are only read for files on a server";

pub struct ReadImagePreview {
    source: Arc<dyn PreviewSourcePort>,
}

impl ReadImagePreview {
    pub fn new(source: Arc<dyn PreviewSourcePort>) -> Self {
        Self { source }
    }
}

impl ReadImagePreviewUseCase for ReadImagePreview {
    fn execute(&self, path: &Location) -> Result<Vec<u8>, FilePreviewError> {
        if path.as_local().is_some() {
            return Err(FilePreviewError::Unsupported(
                LOCAL_IMAGE_MESSAGE.to_owned(),
            ));
        }
        // The announced size refuses a big file before any data moves. The data itself decides for the rest.
        let announced = self.source.read_head(path, 0)?.total_bytes;
        if announced > IMAGE_PREVIEW_LIMIT_BYTES {
            return Err(FilePreviewError::TooLarge);
        }
        let head = self.source.read_head(path, IMAGE_PREVIEW_LIMIT_BYTES + 1)?;
        if head.bytes.len() as u64 > IMAGE_PREVIEW_LIMIT_BYTES {
            return Err(FilePreviewError::TooLarge);
        }
        Ok(head.bytes)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::domains::file_preview::application::use_cases::fake_preview_source::FakePreviewSource;

    fn remote() -> Location {
        Location::parse("remote://nas/photo.png").unwrap()
    }

    #[test]
    fn returns_the_bytes_of_a_small_server_file() {
        let source = Arc::new(FakePreviewSource::with_file(b"\x89PNG"));

        let bytes = ReadImagePreview::new(source).execute(&remote()).unwrap();

        assert_eq!(bytes, b"\x89PNG");
    }

    #[test]
    fn refuses_a_file_announced_as_too_large_without_reading_it() {
        let source = Arc::new(FakePreviewSource::with_announced_file(
            b"",
            IMAGE_PREVIEW_LIMIT_BYTES + 1,
        ));

        let error = ReadImagePreview::new(source.clone())
            .execute(&remote())
            .unwrap_err();

        assert_eq!(error, FilePreviewError::TooLarge);
        assert_eq!(*source.requested_head_limits.lock().unwrap(), vec![0]);
    }

    #[test]
    fn refuses_a_file_whose_data_is_larger_than_the_limit() {
        let content = vec![0u8; IMAGE_PREVIEW_LIMIT_BYTES as usize + 1];
        let source = Arc::new(FakePreviewSource::with_file(&content));

        let error = ReadImagePreview::new(source)
            .execute(&remote())
            .unwrap_err();

        assert_eq!(error, FilePreviewError::TooLarge);
    }

    #[test]
    fn accepts_a_file_of_exactly_the_limit() {
        let content = vec![7u8; IMAGE_PREVIEW_LIMIT_BYTES as usize];
        let source = Arc::new(FakePreviewSource::with_file(&content));

        let bytes = ReadImagePreview::new(source).execute(&remote()).unwrap();

        assert_eq!(bytes.len(), content.len());
    }

    #[test]
    fn refuses_a_file_on_this_computer() {
        let source = Arc::new(FakePreviewSource::with_file(b"x"));
        let local = Location::from(PathBuf::from("/photo.png"));

        let error = ReadImagePreview::new(source.clone())
            .execute(&local)
            .unwrap_err();

        assert!(matches!(error, FilePreviewError::Unsupported(_)));
        assert!(source.requested_head_limits.lock().unwrap().is_empty());
    }
}
