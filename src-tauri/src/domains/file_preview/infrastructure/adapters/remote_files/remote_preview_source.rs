use std::sync::Arc;

use crate::domains::file_preview::application::PreviewSourcePort;
use crate::domains::file_preview::domain::{
    FileHead, FilePreviewError, FolderSummary, FolderWalkLimits,
};
use crate::domains::remote_connections::application::RemoteFilesPort;
use crate::domains::remote_connections::domain::RemoteSessionError;
use crate::domains::shared_kernel::location::{ConnectionId, Location, RemotePath};

const LOCAL_LOCATION_MESSAGE: &str = "A folder on this computer was sent to the server adapter";
const FOLDER_SUMMARY_MESSAGE: &str = "Folder summaries are not available for folders on a server";

/// Reads the start of files on a server through the live session. It never connects.
pub struct RemotePreviewSource {
    files: Arc<dyn RemoteFilesPort>,
}

impl RemotePreviewSource {
    pub fn new(files: Arc<dyn RemoteFilesPort>) -> Self {
        Self { files }
    }
}

impl PreviewSourcePort for RemotePreviewSource {
    fn read_head(
        &self,
        location: &Location,
        limit_bytes: u64,
    ) -> Result<FileHead, FilePreviewError> {
        let (connection_id, path) = remote_parts(location)?;
        let head = self
            .files
            .read_head(connection_id, path, limit_bytes)
            .map_err(map_session_error)?;
        let loaded = head.bytes.len() as u64;
        // A size the server announces is trusted only when the data did not show the end of the file.
        let total_bytes = if head.reached_end {
            loaded
        } else {
            head.announced_size_in_bytes.max(loaded)
        };
        Ok(FileHead {
            bytes: head.bytes,
            total_bytes,
        })
    }

    fn walk_folder(
        &self,
        _location: &Location,
        _limits: &FolderWalkLimits,
    ) -> Result<FolderSummary, FilePreviewError> {
        Err(FilePreviewError::Unsupported(
            FOLDER_SUMMARY_MESSAGE.to_owned(),
        ))
    }
}

fn remote_parts(location: &Location) -> Result<(&ConnectionId, &RemotePath), FilePreviewError> {
    match location {
        Location::Remote {
            connection_id,
            path,
        } => Ok((connection_id, path)),
        Location::Local(_) => Err(FilePreviewError::Unexpected(
            LOCAL_LOCATION_MESSAGE.to_owned(),
        )),
    }
}

fn map_session_error(error: RemoteSessionError) -> FilePreviewError {
    match error {
        RemoteSessionError::NotConnected => FilePreviewError::NotConnected,
        RemoteSessionError::NotFound => FilePreviewError::NotFound,
        RemoteSessionError::PermissionDenied => FilePreviewError::PermissionDenied,
        RemoteSessionError::NotADirectory => FilePreviewError::NotADirectory,
        RemoteSessionError::NotAFile => FilePreviewError::NotAFile,
        RemoteSessionError::Unsupported(reason) => FilePreviewError::Unsupported(reason),
        other => FilePreviewError::Unexpected(other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::file_preview::application::ReadTextPreview;
    use crate::domains::file_preview::application::ReadTextPreviewUseCase;
    use crate::domains::remote_connections::application::testing::FakeRemoteFiles;

    fn server_file(path: &str) -> Location {
        Location::parse(&format!("remote://nas{path}")).unwrap()
    }

    fn source_with(files: &Arc<FakeRemoteFiles>) -> RemotePreviewSource {
        RemotePreviewSource::new(files.clone())
    }

    #[test]
    fn reads_only_the_limit_and_reports_the_real_size() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/a.txt", b"0123456789");

        let head = source_with(&files)
            .read_head(&server_file("/a.txt"), 4)
            .unwrap();

        assert_eq!(head.bytes, b"0123");
        assert_eq!(head.total_bytes, 10);
    }

    #[test]
    fn a_file_shorter_than_the_limit_is_returned_whole() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/a.txt", b"hello");

        let head = source_with(&files)
            .read_head(&server_file("/a.txt"), 100)
            .unwrap();

        assert_eq!(head.bytes, b"hello");
        assert_eq!(head.total_bytes, 5);
    }

    #[test]
    fn a_text_preview_of_a_server_file_is_cut_at_the_limit() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/long.txt", b"0123456789");
        let use_case = ReadTextPreview::new(Arc::new(source_with(&files)));

        let preview = use_case
            .execute(&server_file("/long.txt"), 4)
            .unwrap()
            .unwrap();

        assert_eq!(preview.content, "0123");
        assert!(preview.is_truncated);
        assert_eq!(preview.total_bytes, 10);
    }

    #[test]
    fn a_folder_is_not_a_file() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/folder");

        assert_eq!(
            source_with(&files)
                .read_head(&server_file("/folder"), 10)
                .unwrap_err(),
            FilePreviewError::NotAFile
        );
    }

    #[test]
    fn a_missing_file_is_not_found() {
        let files = Arc::new(FakeRemoteFiles::default());

        assert_eq!(
            source_with(&files)
                .read_head(&server_file("/missing"), 10)
                .unwrap_err(),
            FilePreviewError::NotFound
        );
    }

    #[test]
    fn a_lost_connection_is_not_connected() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/a.txt", b"x");
        files.lose_connection();

        assert_eq!(
            source_with(&files)
                .read_head(&server_file("/a.txt"), 10)
                .unwrap_err(),
            FilePreviewError::NotConnected
        );
    }

    #[test]
    fn a_special_file_is_unsupported() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_special_file("/pipe");

        assert!(matches!(
            source_with(&files)
                .read_head(&server_file("/pipe"), 10)
                .unwrap_err(),
            FilePreviewError::Unsupported(_)
        ));
    }

    #[test]
    fn a_folder_summary_of_a_server_folder_is_unsupported() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/folder");

        assert!(matches!(
            source_with(&files)
                .walk_folder(&server_file("/folder"), &FolderWalkLimits::default())
                .unwrap_err(),
            FilePreviewError::Unsupported(_)
        ));
    }
}
