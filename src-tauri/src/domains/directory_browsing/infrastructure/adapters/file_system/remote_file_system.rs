use std::sync::Arc;

use crate::domains::directory_browsing::application::FileSystemPort;
use crate::domains::directory_browsing::domain::{FileEntry, FileEntryKind, FileSystemError};
use crate::domains::remote_connections::application::RemoteSessionPort;
use crate::domains::remote_connections::domain::{
    RemoteEntry, RemoteEntryKind, RemoteSessionError,
};
use crate::domains::shared_kernel::location::{ConnectionId, Location, RemotePath};

const TOO_MANY_ENTRIES_MESSAGE: &str =
    "The folder has more than 200,000 entries, so it cannot be shown";
const TIMED_OUT_MESSAGE: &str = "The server did not answer in time";
const LOCAL_PATH_MESSAGE: &str = "A local folder was sent to the remote file system";
const HIDDEN_PREFIX: char = '.';

/// Reads remote folders through the remote session port. It never reaches another scope's adapters.
pub struct RemoteFileSystem {
    sessions: Arc<dyn RemoteSessionPort>,
}

impl RemoteFileSystem {
    pub fn new(sessions: Arc<dyn RemoteSessionPort>) -> Self {
        Self { sessions }
    }
}

impl FileSystemPort for RemoteFileSystem {
    fn read_directory(&self, location: &Location) -> Result<Vec<FileEntry>, FileSystemError> {
        let Location::Remote {
            connection_id,
            path,
        } = location
        else {
            return Err(FileSystemError::Unexpected(LOCAL_PATH_MESSAGE.to_owned()));
        };
        let entries = self
            .sessions
            .read_directory(connection_id, path)
            .map_err(map_session_error)?;
        Ok(entries
            .into_iter()
            .filter_map(|entry| file_entry(entry, connection_id, path))
            .collect())
    }

    fn home_directory(&self) -> Option<Location> {
        None
    }
}

fn file_entry(
    entry: RemoteEntry,
    connection_id: &ConnectionId,
    folder: &RemotePath,
) -> Option<FileEntry> {
    let path = folder.join(&entry.name).ok()?;
    Some(FileEntry {
        is_hidden: entry.name.starts_with(HIDDEN_PREFIX),
        path: Location::Remote {
            connection_id: connection_id.clone(),
            path,
        },
        kind: match entry.kind {
            RemoteEntryKind::File => FileEntryKind::File,
            RemoteEntryKind::Directory => FileEntryKind::Directory,
        },
        is_symlink: entry.is_symlink,
        size_in_bytes: entry.size_in_bytes,
        modified_at_millis: entry.modified_at_millis,
        name: entry.name,
    })
}

fn map_session_error(error: RemoteSessionError) -> FileSystemError {
    match error {
        RemoteSessionError::NotConnected => FileSystemError::NotConnected,
        RemoteSessionError::NotFound => FileSystemError::NotFound,
        RemoteSessionError::PermissionDenied => FileSystemError::PermissionDenied,
        RemoteSessionError::NotADirectory => FileSystemError::NotADirectory,
        RemoteSessionError::TooManyEntries => {
            FileSystemError::Unexpected(TOO_MANY_ENTRIES_MESSAGE.to_owned())
        }
        RemoteSessionError::TimedOut => FileSystemError::Unexpected(TIMED_OUT_MESSAGE.to_owned()),
        RemoteSessionError::Unexpected(reason) => FileSystemError::Unexpected(reason),
        other => FileSystemError::Unexpected(other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::domains::remote_connections::application::RemoteSessionPort;
    use crate::domains::remote_connections::domain::{
        ConnectionError, ConnectionProfile, SecretText, SessionAttempt, SessionAttemptToken,
    };

    struct FakeSessions {
        listing: Result<Vec<RemoteEntry>, RemoteSessionError>,
        requested: Mutex<Vec<String>>,
    }

    impl RemoteSessionPort for FakeSessions {
        fn begin_attempt(&self, id: &ConnectionId) -> SessionAttemptToken {
            SessionAttemptToken::new(id.clone(), 1)
        }

        fn end_attempt(&self, _token: &SessionAttemptToken) {}

        fn is_current_attempt(&self, _token: &SessionAttemptToken) -> bool {
            true
        }

        fn connect(
            &self,
            _token: &SessionAttemptToken,
            _profile: &ConnectionProfile,
            _secret: Option<&SecretText>,
        ) -> Result<SessionAttempt, ConnectionError> {
            Err(ConnectionError::Unexpected("not used".to_owned()))
        }

        fn disconnect(&self, _id: &ConnectionId) {}

        fn is_connected(&self, _id: &ConnectionId) -> bool {
            true
        }

        fn read_directory(
            &self,
            _id: &ConnectionId,
            path: &RemotePath,
        ) -> Result<Vec<RemoteEntry>, RemoteSessionError> {
            self.requested
                .lock()
                .unwrap()
                .push(path.as_str().to_owned());
            self.listing.clone()
        }
    }

    fn remote(text: &str) -> Location {
        Location::parse(text).unwrap()
    }

    fn entry(name: &str, kind: RemoteEntryKind) -> RemoteEntry {
        RemoteEntry {
            name: name.to_owned(),
            kind,
            is_symlink: false,
            size_in_bytes: 3,
            modified_at_millis: None,
        }
    }

    #[test]
    fn maps_remote_entries_to_locations_below_the_folder() {
        let sessions = Arc::new(FakeSessions {
            listing: Ok(vec![
                entry("site", RemoteEntryKind::Directory),
                entry(".env", RemoteEntryKind::File),
            ]),
            requested: Mutex::new(Vec::new()),
        });

        let entries = RemoteFileSystem::new(sessions.clone())
            .read_directory(&remote("remote://nas/var/www"))
            .unwrap();

        assert_eq!(entries[0].path, remote("remote://nas/var/www/site"));
        assert_eq!(entries[0].kind, FileEntryKind::Directory);
        assert!(entries[1].is_hidden);
        assert!(!entries[0].is_hidden);
        assert_eq!(sessions.requested.lock().unwrap().as_slice(), ["/var/www"]);
    }

    #[test]
    fn a_missing_session_is_reported_as_not_connected() {
        let sessions = Arc::new(FakeSessions {
            listing: Err(RemoteSessionError::NotConnected),
            requested: Mutex::new(Vec::new()),
        });

        assert_eq!(
            RemoteFileSystem::new(sessions).read_directory(&remote("remote://nas/")),
            Err(FileSystemError::NotConnected)
        );
    }

    #[test]
    fn a_local_location_is_refused() {
        let sessions = Arc::new(FakeSessions {
            listing: Ok(Vec::new()),
            requested: Mutex::new(Vec::new()),
        });

        assert!(
            RemoteFileSystem::new(sessions)
                .read_directory(&Location::from(std::path::PathBuf::from("/tmp")))
                .is_err()
        );
    }

    #[test]
    fn names_that_cannot_join_the_folder_are_skipped() {
        let sessions = Arc::new(FakeSessions {
            listing: Ok(vec![
                entry("a/b", RemoteEntryKind::File),
                entry("ok", RemoteEntryKind::File),
            ]),
            requested: Mutex::new(Vec::new()),
        });

        let entries = RemoteFileSystem::new(sessions)
            .read_directory(&remote("remote://nas/"))
            .unwrap();

        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "ok");
    }
}
