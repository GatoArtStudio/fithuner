use crate::domains::remote_connections::application::RemoteFilesPort;
use crate::domains::remote_connections::domain::{RemoteNodeKind, RemoteSessionError};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

/// Folders nested deeper than this are refused, so a tree can never exhaust the stack or run away.
pub const MAX_REMOVE_DEPTH: usize = 64;
const ROOT_REFUSED_MESSAGE: &str = "The server root cannot be deleted";
const TOO_DEEP_MESSAGE: &str = "The folders nest too deeply to delete safely";

/// Deletes an entry and everything in it. A link is removed as a link and never followed, and the first
/// error in a folder stops the deletion of that folder, so nothing is deleted after a failure.
pub fn remove_remote_tree(
    files: &dyn RemoteFilesPort,
    id: &ConnectionId,
    path: &RemotePath,
) -> Result<(), RemoteSessionError> {
    if path.as_str() == "/" {
        return Err(RemoteSessionError::Unexpected(
            ROOT_REFUSED_MESSAGE.to_owned(),
        ));
    }
    remove_at(files, id, path, 0)
}

fn remove_at(
    files: &dyn RemoteFilesPort,
    id: &ConnectionId,
    path: &RemotePath,
    depth: usize,
) -> Result<(), RemoteSessionError> {
    if depth > MAX_REMOVE_DEPTH {
        return Err(RemoteSessionError::Unexpected(TOO_DEEP_MESSAGE.to_owned()));
    }
    match files.node_info(id, path)?.kind {
        RemoteNodeKind::Directory => {
            for name in files.list_names(id, path)? {
                let child = path
                    .join(&name)
                    .map_err(|error| RemoteSessionError::Unexpected(error.to_string()))?;
                remove_at(files, id, &child, depth + 1)?;
            }
            files.remove_directory(id, path)
        }
        RemoteNodeKind::File | RemoteNodeKind::Symlink | RemoteNodeKind::Other => {
            files.remove_file(id, path)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::application::testing::FakeRemoteFiles;

    fn connection() -> ConnectionId {
        ConnectionId::parse("nas").unwrap()
    }

    fn path(text: &str) -> RemotePath {
        RemotePath::parse(text).unwrap()
    }

    #[test]
    fn deletes_a_folder_and_everything_in_it() {
        let files = FakeRemoteFiles::default();
        files.add_directory("/tree");
        files.add_directory("/tree/inner");
        files.add_file("/tree/inner/deep.txt", b"deep");
        files.add_file("/tree/top.txt", b"top");

        remove_remote_tree(&files, &connection(), &path("/tree")).unwrap();

        assert!(!files.contains("/tree") && !files.contains("/tree/inner/deep.txt"));
    }

    #[test]
    fn removes_a_link_and_never_the_folder_it_points_to() {
        let files = FakeRemoteFiles::default();
        files.add_directory("/outside");
        files.add_file("/outside/keep.txt", b"keep");
        files.add_directory("/tree");
        files.add_link("/tree/link", "/outside");

        remove_remote_tree(&files, &connection(), &path("/tree")).unwrap();

        assert!(!files.contains("/tree/link") && !files.contains("/tree"));
        assert_eq!(files.content("/outside/keep.txt"), Some(b"keep".to_vec()));
    }

    #[test]
    fn refuses_the_server_root() {
        let files = FakeRemoteFiles::default();
        files.add_file("/a.txt", b"a");

        let error = remove_remote_tree(&files, &connection(), &path("/")).unwrap_err();

        assert!(matches!(error, RemoteSessionError::Unexpected(_)));
        assert!(files.contains("/a.txt"));
    }

    #[test]
    fn refuses_folders_nested_past_the_depth_limit() {
        let files = FakeRemoteFiles::default();
        let mut nested = String::new();
        for _ in 0..=MAX_REMOVE_DEPTH + 1 {
            nested.push_str("/d");
            files.add_directory(&nested);
        }

        let error = remove_remote_tree(&files, &connection(), &path("/d")).unwrap_err();

        assert!(matches!(error, RemoteSessionError::Unexpected(_)));
        assert!(files.contains(&nested));
    }

    #[test]
    fn a_folder_with_a_name_it_cannot_list_is_left_untouched() {
        let files = FakeRemoteFiles::default().lists_unrepresentable_name_in("/tree");
        files.add_directory("/tree");
        files.add_file("/tree/a.txt", b"a");

        let error = remove_remote_tree(&files, &connection(), &path("/tree")).unwrap_err();

        assert_eq!(error, RemoteSessionError::UnrepresentableName);
        assert!(files.contains("/tree/a.txt"));
    }
}
