use std::sync::Arc;

use crate::domains::file_operations::application::EntryWriterPort;
use crate::domains::file_operations::domain::FileOperationError;
use crate::domains::remote_connections::application::{RemoteFilesPort, remove_remote_tree};
use crate::domains::remote_connections::domain::RemoteSessionError;
use crate::domains::shared_kernel::location::{ConnectionId, Location, RemotePath};

const LOCAL_LOCATION_MESSAGE: &str = "A folder on this computer was sent to the server adapter";
const DIFFERENT_KINDS_MESSAGE: &str =
    "An item cannot be moved between this computer and a server here; copy it instead";

/// Creates, renames and deletes entries on a server through the live session. Local locations are refused.
pub struct RemoteEntryWriter {
    files: Arc<dyn RemoteFilesPort>,
}

impl RemoteEntryWriter {
    pub fn new(files: Arc<dyn RemoteFilesPort>) -> Self {
        Self { files }
    }
}

impl EntryWriterPort for RemoteEntryWriter {
    fn entry_exists(&self, location: &Location) -> Result<bool, FileOperationError> {
        let (connection_id, path) = remote_parts(location)?;
        match self.files.node_info(connection_id, path) {
            Ok(_) => Ok(true),
            Err(RemoteSessionError::NotFound) => Ok(false),
            Err(error) => Err(map_session_error(error)),
        }
    }

    fn list_entry_names(&self, directory: &Location) -> Result<Vec<String>, FileOperationError> {
        let (connection_id, path) = remote_parts(directory)?;
        self.files
            .list_names(connection_id, path)
            .map_err(map_session_error)
    }

    fn create_file(&self, location: &Location) -> Result<(), FileOperationError> {
        let (connection_id, path) = remote_parts(location)?;
        self.files
            .create_file(connection_id, path, None)
            .map_err(map_session_error)
    }

    fn create_directory(&self, location: &Location) -> Result<(), FileOperationError> {
        let (connection_id, path) = remote_parts(location)?;
        self.files
            .create_directory(connection_id, path)
            .map_err(map_session_error)
    }

    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileOperationError> {
        let (from_connection, from_path) = remote_parts(from)?;
        let (to_connection, to_path) = remote_parts(to)?;
        if from_connection != to_connection {
            return Err(FileOperationError::Unexpected(
                DIFFERENT_KINDS_MESSAGE.to_owned(),
            ));
        }
        self.files
            .rename_if_absent(from_connection, from_path, to_path)
            .map_err(map_session_error)
    }

    /// Deletes permanently. A folder is emptied first, links are removed as links, and `/` is refused.
    fn delete_permanently(&self, location: &Location) -> Result<(), FileOperationError> {
        let (connection_id, path) = remote_parts(location)?;
        remove_remote_tree(self.files.as_ref(), connection_id, path).map_err(map_session_error)
    }
}

fn remote_parts(location: &Location) -> Result<(&ConnectionId, &RemotePath), FileOperationError> {
    match location {
        Location::Remote {
            connection_id,
            path,
        } => Ok((connection_id, path)),
        Location::Local(_) => Err(FileOperationError::Unexpected(
            LOCAL_LOCATION_MESSAGE.to_owned(),
        )),
    }
}

fn map_session_error(error: RemoteSessionError) -> FileOperationError {
    match error {
        RemoteSessionError::NotConnected => FileOperationError::NotConnected,
        RemoteSessionError::NotFound => FileOperationError::NotFound,
        RemoteSessionError::PermissionDenied => FileOperationError::PermissionDenied,
        RemoteSessionError::AlreadyExists => FileOperationError::AlreadyExists,
        other => FileOperationError::Unexpected(other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::domains::remote_connections::application::testing::FakeRemoteFiles;

    fn remote(path: &str) -> Location {
        Location::parse(&format!("remote://nas{path}")).unwrap()
    }

    fn writer(files: &Arc<FakeRemoteFiles>) -> RemoteEntryWriter {
        RemoteEntryWriter::new(files.clone())
    }

    #[test]
    fn creates_a_file_and_a_folder_on_the_server() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/docs");

        writer(&files)
            .create_file(&remote("/docs/note.txt"))
            .unwrap();
        writer(&files)
            .create_directory(&remote("/docs/folder"))
            .unwrap();

        assert!(files.contains("/docs/note.txt") && files.contains("/docs/folder"));
    }

    #[test]
    fn refuses_to_create_over_an_existing_name() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/note.txt", b"keep");

        let error = writer(&files)
            .create_file(&remote("/note.txt"))
            .unwrap_err();

        assert_eq!(error, FileOperationError::AlreadyExists);
        assert_eq!(files.content("/note.txt"), Some(b"keep".to_vec()));
    }

    #[test]
    fn refuses_to_rename_onto_an_existing_entry() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/a.txt", b"a");
        files.add_file("/b.txt", b"b");

        let error = writer(&files)
            .rename(&remote("/a.txt"), &remote("/b.txt"))
            .unwrap_err();

        assert_eq!(error, FileOperationError::AlreadyExists);
        assert_eq!(files.content("/b.txt"), Some(b"b".to_vec()));
        assert!(files.contains("/a.txt"));
    }

    #[test]
    fn deletes_a_folder_tree_and_refuses_the_root() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/tree");
        files.add_file("/tree/a.txt", b"a");

        writer(&files).delete_permanently(&remote("/tree")).unwrap();
        let root_error = writer(&files).delete_permanently(&remote("/")).unwrap_err();

        assert!(!files.contains("/tree"));
        assert!(matches!(root_error, FileOperationError::Unexpected(_)));
    }

    #[test]
    fn listing_a_folder_with_a_name_it_cannot_represent_fails() {
        let files = Arc::new(FakeRemoteFiles::default().lists_unrepresentable_name_in("/tree"));
        files.add_directory("/tree");
        files.add_file("/tree/a.txt", b"a");

        let error = writer(&files)
            .list_entry_names(&remote("/tree"))
            .unwrap_err();

        assert!(matches!(error, FileOperationError::Unexpected(_)));
    }

    #[test]
    fn a_lost_connection_reports_not_connected() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/a.txt", b"a");
        files.lose_connection();

        let error = writer(&files).entry_exists(&remote("/a.txt")).unwrap_err();

        assert_eq!(error, FileOperationError::NotConnected);
    }

    #[test]
    fn local_locations_are_refused_by_the_server_writer() {
        let files = Arc::new(FakeRemoteFiles::default());
        let local = Location::from(PathBuf::from("/data"));

        assert!(writer(&files).create_directory(&local).is_err());
    }
}
