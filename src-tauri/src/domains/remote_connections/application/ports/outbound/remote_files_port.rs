use std::io::Read;

use crate::domains::remote_connections::domain::{RemoteFileHead, RemoteNode, RemoteSessionError};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

/// File operations on a live session. Every call uses the session that already exists and never connects.
/// A lost connection answers `NotConnected` and forgets the session. Blocking, like `RemoteSessionPort`.
pub trait RemoteFilesPort: Send + Sync {
    /// The entry itself: a link is described, never followed.
    fn node_info(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemoteNode, RemoteSessionError>;
    /// The names of a folder. Fails with `UnrepresentableName` when the server lists a name that is not one
    /// plain entry, so a caller never acts on a partial listing.
    fn list_names(
        &self,
        id: &ConnectionId,
        folder: &RemotePath,
    ) -> Result<Vec<String>, RemoteSessionError>;
    fn canonicalize(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemotePath, RemoteSessionError>;
    fn create_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError>;
    /// Creates an empty file. Fails with `AlreadyExists` when the path is taken.
    fn create_file(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
    ) -> Result<(), RemoteSessionError>;
    /// Sets the permission bits and the modified time (in seconds) of an existing entry. Callers decide
    /// whether a refusal matters.
    fn set_attributes(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
        modified_at_seconds: Option<u32>,
    ) -> Result<(), RemoteSessionError>;
    /// Renames only when the target does not exist.
    fn rename_if_absent(
        &self,
        id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError>;
    /// True when the server can rename over an existing file in one step.
    fn has_posix_rename(&self, id: &ConnectionId) -> bool;
    /// Renames and replaces the target in one step. `Unsupported` when the server lacks the extension.
    fn posix_rename(
        &self,
        id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError>;
    fn remove_file(&self, id: &ConnectionId, path: &RemotePath) -> Result<(), RemoteSessionError>;
    fn remove_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError>;
    fn read_link(&self, id: &ConnectionId, path: &RemotePath)
    -> Result<String, RemoteSessionError>;
    /// Creates a link at `link` that points to `target`, the text stored in the link.
    fn create_link(
        &self,
        id: &ConnectionId,
        target: &str,
        link: &RemotePath,
    ) -> Result<(), RemoteSessionError>;
    /// Reads at most `limit_bytes` from the start of a file, following links. It stops asking the server at the
    /// limit. A folder answers `NotAFile`; a FIFO, socket or device answers `Unsupported`.
    fn read_head(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        limit_bytes: u64,
    ) -> Result<RemoteFileHead, RemoteSessionError>;
    /// Sends the file to `on_chunk` in order. `on_chunk` returns false to stop; the call then fails with `Cancelled`.
    fn download(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        on_chunk: &mut dyn FnMut(&[u8]) -> bool,
    ) -> Result<(), RemoteSessionError>;
    /// Writes everything `source` holds into an existing file, from its start. `on_chunk` receives the bytes
    /// of each acknowledged write and returns false to stop, which fails with `Cancelled`.
    fn upload(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        source: &mut dyn Read,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), RemoteSessionError>;
}
