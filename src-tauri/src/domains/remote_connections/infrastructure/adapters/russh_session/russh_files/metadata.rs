use std::sync::Arc;
use std::time::UNIX_EPOCH;

use russh_sftp::protocol::{FileAttributes, FileType, Name};

use super::RusshRemoteFiles;
use super::requests::{live_session, run, run_untimed};
use crate::domains::remote_connections::domain::{
    RemoteNode, RemoteNodeKind, RemoteSessionError, entry_name_from_bytes,
};
use crate::domains::remote_connections::infrastructure::adapters::russh_session::error_mapping::sftp_error;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::sftp_listing::read_names;
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

const UNREPRESENTABLE_MESSAGE: &str = "The server returned a path that is not valid text";

pub fn node_info(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
) -> Result<RemoteNode, RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    run(files, id, &session, async move {
        let attributes = sftp.lstat(path).await.map_err(sftp_error)?;
        Ok(node_from(&attributes.attrs))
    })
}

pub fn list_names(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    folder: &RemotePath,
) -> Result<Vec<String>, RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let folder = folder.as_str().to_owned();
    run_untimed(files, id, &session, async move {
        let entries = read_names(&sftp, &folder).await?;
        strict_names(&entries)
    })
}

pub fn canonicalize(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
) -> Result<RemotePath, RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    let text = run(files, id, &session, async move {
        let name = sftp.realpath(path).await.map_err(sftp_error)?;
        first_text(&name)
    })?;
    RemotePath::parse(&text)
        .map_err(|_| RemoteSessionError::Unexpected(UNREPRESENTABLE_MESSAGE.to_owned()))
}

pub fn read_link(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
) -> Result<String, RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    run(files, id, &session, async move {
        let name = sftp.readlink(path).await.map_err(sftp_error)?;
        first_text(&name)
    })
}

/// Creates the link with OpenSSH's argument order. The OpenSSH server reads the target first and the link
/// path second, the reverse of the draft. The argument names of `symlink` follow the draft, so the target
/// is passed in the first position. The `sshd` test `copies_a_link_inside_the_server` checks this.
pub fn create_link(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    target: &str,
    link: &RemotePath,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let target = target.to_owned();
    let link = link.as_str().to_owned();
    run(files, id, &session, async move {
        sftp.symlink(target, link)
            .await
            .map(drop)
            .map_err(sftp_error)
    })
}

/// Names of a folder. Dot entries are not entries; any other name that is not one plain entry fails the whole listing.
fn strict_names(entries: &[russh_sftp::protocol::File]) -> Result<Vec<String>, RemoteSessionError> {
    entries
        .iter()
        .filter(|file| !matches!(file.filename.as_bytes(), b"." | b".."))
        .map(|file| {
            entry_name_from_bytes(file.filename.as_bytes())
                .map(str::to_owned)
                .ok_or(RemoteSessionError::UnrepresentableName)
        })
        .collect()
}

fn first_text(name: &Name) -> Result<String, RemoteSessionError> {
    name.files
        .first()
        .and_then(|file| file.filename.to_str().ok())
        .map(str::to_owned)
        .ok_or_else(|| RemoteSessionError::Unexpected(UNREPRESENTABLE_MESSAGE.to_owned()))
}

/// Without permissions the server sent no type, so the entry is a file. A FIFO, socket or device is
/// refused for copies, so it is kept apart from files.
pub(super) fn node_from(attributes: &FileAttributes) -> RemoteNode {
    let kind = match attributes.file_type() {
        FileType::Dir => RemoteNodeKind::Directory,
        FileType::Symlink => RemoteNodeKind::Symlink,
        FileType::File => RemoteNodeKind::File,
        FileType::Other if attributes.permissions.is_some_and(is_special_mode) => {
            RemoteNodeKind::Other
        }
        FileType::Other => RemoteNodeKind::File,
    };
    RemoteNode {
        kind,
        size_in_bytes: attributes.len(),
        permissions: attributes.permissions,
        modified_at_millis: attributes
            .modified()
            .ok()
            .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
            .and_then(|elapsed| u64::try_from(elapsed.as_millis()).ok()),
    }
}

/// The type bits of a mode for a FIFO, character device, block device and socket.
fn is_special_mode(mode: u32) -> bool {
    const TYPE_MASK: u32 = 0o170_000;
    const FIFO: u32 = 0o010_000;
    const CHARACTER_DEVICE: u32 = 0o020_000;
    const BLOCK_DEVICE: u32 = 0o060_000;
    const SOCKET: u32 = 0o140_000;
    matches!(
        mode & TYPE_MASK,
        FIFO | CHARACTER_DEVICE | BLOCK_DEVICE | SOCKET
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_entry_without_permissions_is_a_file() {
        let attributes = FileAttributes::empty();

        assert_eq!(node_from(&attributes).kind, RemoteNodeKind::File);
    }

    #[test]
    fn a_fifo_socket_or_device_is_kept_apart_from_files() {
        for mode in [0o010_644, 0o140_755, 0o020_600, 0o060_660] {
            let attributes = FileAttributes {
                permissions: Some(mode),
                ..FileAttributes::empty()
            };

            assert_eq!(
                node_from(&attributes).kind,
                RemoteNodeKind::Other,
                "mode {mode:o}"
            );
        }
    }

    #[test]
    fn a_regular_file_with_only_permission_bits_is_a_file() {
        let attributes = FileAttributes {
            permissions: Some(0o644),
            ..FileAttributes::empty()
        };

        assert_eq!(node_from(&attributes).kind, RemoteNodeKind::File);
    }
}
