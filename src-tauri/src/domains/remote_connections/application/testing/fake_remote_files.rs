use std::collections::{BTreeMap, HashSet};
use std::io::Read;
use std::sync::Mutex;

use crate::domains::remote_connections::application::RemoteFilesPort;
use crate::domains::remote_connections::domain::{
    RemoteFileHead, RemoteNode, RemoteNodeKind, RemoteSessionError,
};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

const CHUNK_BYTES: usize = 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
enum FakeNode {
    File {
        content: Vec<u8>,
        permissions: Option<u32>,
    },
    Directory,
    Link {
        target: String,
    },
    Special,
}

#[derive(Default)]
struct FakeState {
    nodes: BTreeMap<String, FakeNode>,
    connected: bool,
    posix_rename: bool,
    cut_after_bytes: Option<u64>,
    bytes_moved: u64,
    folders_with_unrepresentable_names: HashSet<String>,
    fail_next_rename_onto: Option<String>,
    time_out_after_moving_from: Option<String>,
    announced_sizes: BTreeMap<String, u64>,
    refuses_attribute_changes: bool,
}

/// An in-memory server tree for use case tests. It stands for the one connection the tests use.
/// It can lose the connection after a number of bytes, and it can list a folder with a name it cannot represent.
pub struct FakeRemoteFiles {
    state: Mutex<FakeState>,
}

impl Default for FakeRemoteFiles {
    fn default() -> Self {
        let mut state = FakeState {
            connected: true,
            ..FakeState::default()
        };
        state.nodes.insert("/".to_owned(), FakeNode::Directory);
        Self {
            state: Mutex::new(state),
        }
    }
}

impl FakeRemoteFiles {
    pub fn with_posix_rename(self) -> Self {
        self.lock().posix_rename = true;
        self
    }

    /// The connection is lost once this many bytes have moved in downloads and uploads.
    pub fn cut_after_bytes(self, bytes: u64) -> Self {
        self.lock().cut_after_bytes = Some(bytes);
        self
    }

    pub fn lists_unrepresentable_name_in(self, folder: &str) -> Self {
        self.lock()
            .folders_with_unrepresentable_names
            .insert(folder.to_owned());
        self
    }

    /// The next rename onto this path fails once, as a server refusing it would.
    pub fn fails_next_rename_onto(self, path: &str) -> Self {
        self.lock().fail_next_rename_onto = Some(path.to_owned());
        self
    }

    /// The next rename from this path moves the entry and then answers `TimedOut`, as a server that is slow to answer would.
    pub fn times_out_after_moving_from(self, path: &str) -> Self {
        self.lock().time_out_after_moving_from = Some(path.to_owned());
        self
    }

    /// The file reports this size instead of its real one, as a server does when a file changes under a copy.
    pub fn announces_size(self, path: &str, size: u64) -> Self {
        self.lock().announced_sizes.insert(path.to_owned(), size);
        self
    }

    /// Every attribute change fails with a generic failure, as a server that does not allow it does.
    pub fn refuses_attribute_changes(self) -> Self {
        self.lock().refuses_attribute_changes = true;
        self
    }

    /// Makes every later call fail with `NotConnected`, as a dropped connection does.
    pub fn lose_connection(&self) {
        self.lock().connected = false;
    }

    pub fn add_directory(&self, path: &str) {
        self.lock()
            .nodes
            .insert(path.to_owned(), FakeNode::Directory);
    }

    pub fn add_file(&self, path: &str, content: &[u8]) {
        self.lock().nodes.insert(
            path.to_owned(),
            FakeNode::File {
                content: content.to_vec(),
                permissions: Some(0o644),
            },
        );
    }

    /// A FIFO, socket or device: it is listed and can be deleted, but it has no content to copy.
    pub fn add_special_file(&self, path: &str) {
        self.lock().nodes.insert(path.to_owned(), FakeNode::Special);
    }

    pub fn add_link(&self, path: &str, target: &str) {
        self.lock().nodes.insert(
            path.to_owned(),
            FakeNode::Link {
                target: target.to_owned(),
            },
        );
    }

    pub fn contains(&self, path: &str) -> bool {
        self.lock().nodes.contains_key(path)
    }

    pub fn content(&self, path: &str) -> Option<Vec<u8>> {
        match self.lock().nodes.get(path) {
            Some(FakeNode::File { content, .. }) => Some(content.clone()),
            _ => None,
        }
    }

    pub fn paths(&self) -> Vec<String> {
        self.lock().nodes.keys().cloned().collect()
    }

    #[cfg(unix)]
    pub fn permissions(&self, path: &str) -> Option<u32> {
        match self.lock().nodes.get(path) {
            Some(FakeNode::File { permissions, .. }) => *permissions,
            _ => None,
        }
    }

    pub fn is_connected(&self) -> bool {
        self.lock().connected
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, FakeState> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn live(state: &FakeState) -> Result<(), RemoteSessionError> {
        if state.connected {
            Ok(())
        } else {
            Err(RemoteSessionError::NotConnected)
        }
    }

    fn key(path: &RemotePath) -> String {
        path.as_str().to_owned()
    }

    /// Fails when the parent of the path is missing or is not a folder.
    fn require_parent_folder(
        state: &FakeState,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        let parent = path.parent().ok_or(RemoteSessionError::AlreadyExists)?;
        match state.nodes.get(parent.as_str()) {
            Some(FakeNode::Directory) => Ok(()),
            Some(_) => Err(RemoteSessionError::NotADirectory),
            None => Err(RemoteSessionError::NotFound),
        }
    }

    /// Moves the transferred byte count on by one chunk and cuts the connection when the limit is reached.
    fn account_chunk(state: &mut FakeState, bytes: usize) -> Result<(), RemoteSessionError> {
        Self::live(state)?;
        state.bytes_moved += bytes as u64;
        if state
            .cut_after_bytes
            .is_some_and(|limit| state.bytes_moved >= limit)
        {
            state.connected = false;
            return Err(RemoteSessionError::NotConnected);
        }
        Ok(())
    }
}

fn kind_of(node: &FakeNode) -> RemoteNodeKind {
    match node {
        FakeNode::File { .. } => RemoteNodeKind::File,
        FakeNode::Directory => RemoteNodeKind::Directory,
        FakeNode::Link { .. } => RemoteNodeKind::Symlink,
        FakeNode::Special => RemoteNodeKind::Other,
    }
}

impl RemoteFilesPort for FakeRemoteFiles {
    fn node_info(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemoteNode, RemoteSessionError> {
        let state = self.lock();
        Self::live(&state)?;
        let node = state
            .nodes
            .get(&Self::key(path))
            .ok_or(RemoteSessionError::NotFound)?;
        let (real_size, permissions) = match node {
            FakeNode::File {
                content,
                permissions,
            } => (content.len() as u64, *permissions),
            _ => (0, None),
        };
        let size_in_bytes = state
            .announced_sizes
            .get(&Self::key(path))
            .copied()
            .unwrap_or(real_size);
        Ok(RemoteNode {
            kind: kind_of(node),
            size_in_bytes,
            permissions,
            modified_at_millis: None,
        })
    }

    fn list_names(
        &self,
        _id: &ConnectionId,
        folder: &RemotePath,
    ) -> Result<Vec<String>, RemoteSessionError> {
        let state = self.lock();
        Self::live(&state)?;
        match state.nodes.get(&Self::key(folder)) {
            Some(FakeNode::Directory) => {}
            Some(_) => return Err(RemoteSessionError::NotADirectory),
            None => return Err(RemoteSessionError::NotFound),
        }
        if state
            .folders_with_unrepresentable_names
            .contains(folder.as_str())
        {
            return Err(RemoteSessionError::UnrepresentableName);
        }
        Ok(state
            .nodes
            .keys()
            .filter_map(|key| RemotePath::parse(key).ok())
            .filter(|path| path.parent().as_ref() == Some(folder))
            .filter_map(|path| path.file_name().map(str::to_owned))
            .collect())
    }

    fn canonicalize(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemotePath, RemoteSessionError> {
        let state = self.lock();
        Self::live(&state)?;
        if state.nodes.contains_key(&Self::key(path)) {
            Ok(path.clone())
        } else {
            Err(RemoteSessionError::NotFound)
        }
    }

    fn create_directory(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        if state.nodes.contains_key(&Self::key(path)) {
            // OpenSSH answers a folder that already exists with a generic failure, not with a name clash.
            return Err(RemoteSessionError::Unexpected("Failure".to_owned()));
        }
        Self::require_parent_folder(&state, path)?;
        state.nodes.insert(Self::key(path), FakeNode::Directory);
        Ok(())
    }

    fn create_file(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
    ) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        if state.nodes.contains_key(&Self::key(path)) {
            return Err(RemoteSessionError::AlreadyExists);
        }
        Self::require_parent_folder(&state, path)?;
        state.nodes.insert(
            Self::key(path),
            FakeNode::File {
                content: Vec::new(),
                permissions,
            },
        );
        Ok(())
    }

    fn rename_if_absent(
        &self,
        _id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        if state.fail_next_rename_onto.as_deref() == Some(to.as_str()) {
            state.fail_next_rename_onto = None;
            return Err(RemoteSessionError::Unexpected(
                "the server refused the rename".to_owned(),
            ));
        }
        if !state.nodes.contains_key(&Self::key(from)) {
            return Err(RemoteSessionError::NotFound);
        }
        if state.nodes.contains_key(&Self::key(to)) {
            return Err(RemoteSessionError::AlreadyExists);
        }
        Self::require_parent_folder(&state, to)?;
        move_subtree(&mut state.nodes, from, to);
        if state.time_out_after_moving_from.as_deref() == Some(from.as_str()) {
            state.time_out_after_moving_from = None;
            return Err(RemoteSessionError::TimedOut);
        }
        Ok(())
    }

    fn set_attributes(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
        _modified_at_seconds: Option<u32>,
    ) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        if state.refuses_attribute_changes {
            return Err(RemoteSessionError::Unexpected("Failure".to_owned()));
        }
        match state.nodes.get_mut(&Self::key(path)) {
            Some(FakeNode::File {
                permissions: current,
                ..
            }) => {
                if permissions.is_some() {
                    *current = permissions;
                }
                Ok(())
            }
            Some(_) => Ok(()),
            None => Err(RemoteSessionError::NotFound),
        }
    }

    fn has_posix_rename(&self, _id: &ConnectionId) -> bool {
        self.lock().posix_rename
    }

    fn posix_rename(
        &self,
        _id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        if !state.posix_rename {
            return Err(RemoteSessionError::Unsupported(
                "no posix rename".to_owned(),
            ));
        }
        if !state.nodes.contains_key(&Self::key(from)) {
            return Err(RemoteSessionError::NotFound);
        }
        Self::require_parent_folder(&state, to)?;
        state.nodes.remove(&Self::key(to));
        move_subtree(&mut state.nodes, from, to);
        Ok(())
    }

    fn remove_file(&self, _id: &ConnectionId, path: &RemotePath) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        match state.nodes.get(&Self::key(path)) {
            Some(FakeNode::Directory) => {
                Err(RemoteSessionError::Unexpected("is a folder".to_owned()))
            }
            Some(_) => {
                state.nodes.remove(&Self::key(path));
                Ok(())
            }
            None => Err(RemoteSessionError::NotFound),
        }
    }

    fn remove_directory(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        match state.nodes.get(&Self::key(path)) {
            Some(FakeNode::Directory) => {}
            Some(_) => return Err(RemoteSessionError::NotADirectory),
            None => return Err(RemoteSessionError::NotFound),
        }
        let has_children = state.nodes.keys().any(|key| {
            RemotePath::parse(key)
                .ok()
                .is_some_and(|child| child.parent().as_ref() == Some(path))
        });
        if has_children {
            return Err(RemoteSessionError::Unexpected(
                "the folder is not empty".to_owned(),
            ));
        }
        state.nodes.remove(&Self::key(path));
        Ok(())
    }

    fn read_link(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<String, RemoteSessionError> {
        let state = self.lock();
        Self::live(&state)?;
        match state.nodes.get(&Self::key(path)) {
            Some(FakeNode::Link { target }) => Ok(target.clone()),
            Some(_) => Err(RemoteSessionError::Unexpected("not a link".to_owned())),
            None => Err(RemoteSessionError::NotFound),
        }
    }

    fn create_link(
        &self,
        _id: &ConnectionId,
        target: &str,
        link: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        let mut state = self.lock();
        Self::live(&state)?;
        if state.nodes.contains_key(&Self::key(link)) {
            return Err(RemoteSessionError::AlreadyExists);
        }
        Self::require_parent_folder(&state, link)?;
        state.nodes.insert(
            Self::key(link),
            FakeNode::Link {
                target: target.to_owned(),
            },
        );
        Ok(())
    }

    fn read_head(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
        limit_bytes: u64,
    ) -> Result<RemoteFileHead, RemoteSessionError> {
        let state = self.lock();
        Self::live(&state)?;
        let key = Self::key(path);
        let node = match state.nodes.get(&key) {
            Some(FakeNode::Link { target }) => state.nodes.get(target),
            other => other,
        };
        match node {
            Some(FakeNode::File { content, .. }) => {
                let length = content.len().min(limit_bytes as usize);
                let announced_size_in_bytes = state
                    .announced_sizes
                    .get(&key)
                    .copied()
                    .unwrap_or(content.len() as u64);
                Ok(RemoteFileHead {
                    bytes: content[..length].to_vec(),
                    reached_end: (content.len() as u64) < limit_bytes,
                    announced_size_in_bytes,
                })
            }
            Some(FakeNode::Special) => Err(RemoteSessionError::Unsupported(
                "Only regular files can be read from a server".to_owned(),
            )),
            Some(FakeNode::Directory | FakeNode::Link { .. }) => Err(RemoteSessionError::NotAFile),
            None => Err(RemoteSessionError::NotFound),
        }
    }

    fn download(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
        on_chunk: &mut dyn FnMut(&[u8]) -> bool,
    ) -> Result<(), RemoteSessionError> {
        let content = {
            let state = self.lock();
            Self::live(&state)?;
            match state.nodes.get(&Self::key(path)) {
                Some(FakeNode::File { content, .. }) => content.clone(),
                Some(_) => return Err(RemoteSessionError::NotADirectory),
                None => return Err(RemoteSessionError::NotFound),
            }
        };
        for chunk in content.chunks(CHUNK_BYTES) {
            Self::account_chunk(&mut self.lock(), chunk.len())?;
            if !on_chunk(chunk) {
                return Err(RemoteSessionError::Cancelled);
            }
        }
        Ok(())
    }

    fn upload(
        &self,
        _id: &ConnectionId,
        path: &RemotePath,
        source: &mut dyn Read,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), RemoteSessionError> {
        {
            let state = self.lock();
            Self::live(&state)?;
            if !matches!(
                state.nodes.get(&Self::key(path)),
                Some(FakeNode::File { .. })
            ) {
                return Err(RemoteSessionError::NotFound);
            }
        }
        let mut buffer = vec![0u8; CHUNK_BYTES];
        loop {
            let read = source
                .read(&mut buffer)
                .map_err(|error| RemoteSessionError::Unexpected(error.to_string()))?;
            if read == 0 {
                return Ok(());
            }
            {
                let mut state = self.lock();
                Self::account_chunk(&mut state, read)?;
                if let Some(FakeNode::File { content, .. }) = state.nodes.get_mut(&Self::key(path))
                {
                    content.extend_from_slice(&buffer[..read]);
                }
            }
            if !on_chunk(read as u64) {
                return Err(RemoteSessionError::Cancelled);
            }
        }
    }
}

/// Moves a node and everything below it, comparing by components.
fn move_subtree(nodes: &mut BTreeMap<String, FakeNode>, from: &RemotePath, to: &RemotePath) {
    let moved: Vec<(String, FakeNode)> = nodes
        .keys()
        .filter(|key| {
            RemotePath::parse(key)
                .ok()
                .is_some_and(|path| path.starts_with(from))
        })
        .cloned()
        .collect::<Vec<_>>()
        .into_iter()
        .filter_map(|key| nodes.remove(&key).map(|node| (key, node)))
        .collect();
    for (key, node) in moved {
        let suffix = &key[from.as_str().len()..];
        let target = format!("{}{suffix}", to.as_str().trim_end_matches('/'));
        nodes.insert(target, node);
    }
}
