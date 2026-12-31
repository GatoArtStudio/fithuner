mod changes;
mod head;
mod metadata;
pub(super) mod requests;
mod transfers;

use std::io::Read;
use std::sync::Arc;

use tokio::runtime::{Handle as RuntimeHandle, Runtime};

use super::session_registry::SessionRegistry;
use crate::domains::remote_connections::application::RemoteFilesPort;
use crate::domains::remote_connections::domain::{RemoteFileHead, RemoteNode, RemoteSessionError};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

/// File operations on the sessions of the SFTP adapter. It shares the registry and the runtime of
/// `RusshRemoteSession`, so it sees the same sessions and never opens one.
pub struct RusshRemoteFiles {
    _runtime: Arc<Runtime>,
    runtime: RuntimeHandle,
    sessions: Arc<SessionRegistry>,
}

impl RusshRemoteFiles {
    pub(super) fn new(runtime: Arc<Runtime>, sessions: Arc<SessionRegistry>) -> Self {
        let runtime_handle = runtime.handle().clone();
        Self {
            _runtime: runtime,
            runtime: runtime_handle,
            sessions,
        }
    }
}

impl RemoteFilesPort for RusshRemoteFiles {
    fn node_info(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemoteNode, RemoteSessionError> {
        metadata::node_info(self, id, path)
    }

    fn list_names(
        &self,
        id: &ConnectionId,
        folder: &RemotePath,
    ) -> Result<Vec<String>, RemoteSessionError> {
        metadata::list_names(self, id, folder)
    }

    fn canonicalize(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemotePath, RemoteSessionError> {
        metadata::canonicalize(self, id, path)
    }

    fn create_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        changes::create_directory(self, id, path)
    }

    fn create_file(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
    ) -> Result<(), RemoteSessionError> {
        changes::create_file(self, id, path, permissions)
    }

    fn set_attributes(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
        modified_at_seconds: Option<u32>,
    ) -> Result<(), RemoteSessionError> {
        changes::set_attributes(self, id, path, permissions, modified_at_seconds)
    }

    fn rename_if_absent(
        &self,
        id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        changes::rename_if_absent(self, id, from, to)
    }

    fn has_posix_rename(&self, id: &ConnectionId) -> bool {
        requests::live_session(self, id)
            .map(|session| session.capabilities.posix_rename)
            .unwrap_or(false)
    }

    fn posix_rename(
        &self,
        id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        changes::posix_rename(self, id, from, to)
    }

    fn remove_file(&self, id: &ConnectionId, path: &RemotePath) -> Result<(), RemoteSessionError> {
        changes::remove_file(self, id, path)
    }

    fn remove_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        changes::remove_directory(self, id, path)
    }

    fn read_link(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<String, RemoteSessionError> {
        metadata::read_link(self, id, path)
    }

    fn create_link(
        &self,
        id: &ConnectionId,
        target: &str,
        link: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        metadata::create_link(self, id, target, link)
    }

    fn read_head(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        limit_bytes: u64,
    ) -> Result<RemoteFileHead, RemoteSessionError> {
        head::read_head(self, id, path, limit_bytes)
    }

    fn download(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        on_chunk: &mut dyn FnMut(&[u8]) -> bool,
    ) -> Result<(), RemoteSessionError> {
        transfers::download(self, id, path, on_chunk)
    }

    fn upload(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        source: &mut dyn Read,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), RemoteSessionError> {
        transfers::upload(self, id, path, source, on_chunk)
    }
}
