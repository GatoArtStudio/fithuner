use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::domains::file_transfer::application::ports::TransferFileSystemPort;
use crate::domains::file_transfer::domain::{EntryInfo, EntryKind, FileTransferError};
use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Clone, PartialEq, Eq)]
enum Node {
    File { size: u64 },
    Directory,
    Symlink,
}

#[derive(Default)]
pub struct FakeTransferFileSystem {
    nodes: Mutex<BTreeMap<PathBuf, Node>>,
    unreadable: Mutex<HashSet<PathBuf>>,
    added_during_copy: Mutex<Vec<(PathBuf, PathBuf)>>,
    crosses_devices: bool,
    ignores_case: bool,
}

impl FakeTransferFileSystem {
    pub fn new() -> Self {
        let file_system = Self::default();
        file_system.add_directory("/");
        file_system
    }

    pub fn on_another_device(mut self) -> Self {
        self.crosses_devices = true;
        self
    }

    /// Names that differ only in case are one entry, as on Windows and on macOS by default.
    pub fn ignoring_case(mut self) -> Self {
        self.ignores_case = true;
        self
    }

    pub fn add_directory(&self, path: &str) {
        let mut nodes = self.nodes.lock().unwrap();
        for ancestor in Path::new(path).ancestors() {
            let key = resolve(self.ignores_case, &nodes, ancestor);
            nodes.entry(key).or_insert(Node::Directory);
        }
    }

    pub fn add_file(&self, path: &str, size: u64) {
        if let Some(parent) = Path::new(path).parent() {
            self.add_directory(&parent.to_string_lossy());
        }
        let mut nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, Path::new(path));
        nodes.insert(key, Node::File { size });
    }

    /// Makes `added` appear in the folder tree when `source` is copied, as if another program wrote to it.
    pub fn add_file_during_copy_of(&self, source: &str, added: &str) {
        self.added_during_copy
            .lock()
            .unwrap()
            .push((PathBuf::from(source), PathBuf::from(added)));
    }

    pub fn make_unreadable(&self, path: &str) {
        self.unreadable.lock().unwrap().insert(PathBuf::from(path));
    }

    pub fn contains(&self, path: &str) -> bool {
        let nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, Path::new(path));
        nodes.contains_key(&key)
    }

    pub fn file_size(&self, path: &str) -> Option<u64> {
        let nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, Path::new(path));
        match nodes.get(&key) {
            Some(Node::File { size }) => Some(*size),
            _ => None,
        }
    }
}

fn local_path(location: &Location) -> Result<&Path, FileTransferError> {
    location.as_local().ok_or(FileTransferError::NotFound)
}

/// The stored spelling of `path`. Without case folding it is `path`; with it, each component takes the
/// spelling that is already stored, so `/dest/dir` finds `/Dest/Dir`.
fn resolve(ignores_case: bool, nodes: &BTreeMap<PathBuf, Node>, path: &Path) -> PathBuf {
    if !ignores_case {
        return path.to_path_buf();
    }
    let mut resolved = PathBuf::new();
    for component in path.components() {
        resolved.push(component.as_os_str());
        let folded = fold(&resolved);
        if let Some(existing) = nodes.keys().find(|key| fold(key) == folded) {
            resolved = existing.clone();
        }
    }
    resolved
}

/// Folds a path by its components, so a trailing separator left by a join does not change the name.
fn fold(path: &Path) -> String {
    let normalized: PathBuf = path.components().collect();
    normalized.to_string_lossy().to_lowercase()
}

impl TransferFileSystemPort for FakeTransferFileSystem {
    fn is_same_folder(
        &self,
        source: &Location,
        target: &Location,
    ) -> Result<bool, FileTransferError> {
        Ok(source == target)
    }

    fn entry_info(&self, location: &Location) -> Result<EntryInfo, FileTransferError> {
        let nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, local_path(location)?);
        match nodes.get(&key) {
            Some(Node::File { size }) => Ok(EntryInfo {
                kind: EntryKind::File,
                size_in_bytes: *size,
                modified_at_millis: None,
            }),
            Some(Node::Directory) => Ok(EntryInfo {
                kind: EntryKind::Directory,
                size_in_bytes: 0,
                modified_at_millis: None,
            }),
            Some(Node::Symlink) => Ok(EntryInfo {
                kind: EntryKind::Symlink,
                size_in_bytes: 0,
                modified_at_millis: None,
            }),
            None => Err(FileTransferError::NotFound),
        }
    }

    fn exists(&self, path: &Location) -> Result<bool, FileTransferError> {
        let nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, local_path(path)?);
        Ok(nodes.contains_key(&key))
    }

    fn read_children(&self, directory: &Location) -> Result<Vec<Location>, FileTransferError> {
        let directory = local_path(directory)?;
        if self.unreadable.lock().unwrap().contains(directory) {
            return Err(FileTransferError::PermissionDenied);
        }
        let nodes = self.nodes.lock().unwrap();
        let folder = resolve(self.ignores_case, &nodes, directory);
        Ok(nodes
            .keys()
            .filter(|path| path.parent() == Some(folder.as_path()))
            .cloned()
            .map(Location::from)
            .collect())
    }

    fn canonicalize(&self, path: &Location) -> Result<Location, FileTransferError> {
        if self.exists(path)? {
            Ok(path.clone())
        } else {
            Err(FileTransferError::NotFound)
        }
    }

    fn create_directory(&self, path: &Location) -> Result<(), FileTransferError> {
        let mut nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, local_path(path)?);
        nodes.entry(key).or_insert(Node::Directory);
        Ok(())
    }

    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileTransferError> {
        if self.crosses_devices {
            return Err(FileTransferError::CrossesDevices);
        }
        let mut nodes = self.nodes.lock().unwrap();
        let from = resolve(self.ignores_case, &nodes, local_path(from)?);
        let to = resolve(self.ignores_case, &nodes, local_path(to)?);
        let moved: Vec<PathBuf> = nodes
            .keys()
            .filter(|path| path.starts_with(&from))
            .cloned()
            .collect();
        for old_path in moved {
            let node = nodes.remove(&old_path).unwrap();
            let relative = old_path.strip_prefix(&from).unwrap();
            nodes.insert(to.join(relative), node);
        }
        Ok(())
    }

    fn remove_entry(&self, path: &Location) -> Result<(), FileTransferError> {
        let mut nodes = self.nodes.lock().unwrap();
        let path = resolve(self.ignores_case, &nodes, local_path(path)?);
        nodes.retain(|existing, _| !existing.starts_with(&path));
        Ok(())
    }

    fn remove_empty_directory(&self, path: &Location) -> Result<(), FileTransferError> {
        let mut nodes = self.nodes.lock().unwrap();
        let path = resolve(self.ignores_case, &nodes, local_path(path)?);
        match nodes.get(&path) {
            Some(Node::Directory) => {}
            Some(_) => {
                return Err(FileTransferError::Unexpected(
                    "the item is not a folder".to_owned(),
                ));
            }
            None => return Err(FileTransferError::NotFound),
        }
        if nodes.keys().any(|key| key.parent() == Some(path.as_path())) {
            return Err(FileTransferError::Unexpected(
                "the folder is not empty".to_owned(),
            ));
        }
        nodes.remove(&path);
        Ok(())
    }

    fn copy_symlink(&self, _source: &Location, target: &Location) -> Result<(), FileTransferError> {
        let mut nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, local_path(target)?);
        nodes.insert(key, Node::Symlink);
        Ok(())
    }

    fn copy_file(
        &self,
        source: &Location,
        target: &Location,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), FileTransferError> {
        let source_path = local_path(source)?;
        if self.unreadable.lock().unwrap().contains(source_path) {
            return Err(FileTransferError::PermissionDenied);
        }
        let size = {
            let nodes = self.nodes.lock().unwrap();
            let key = resolve(self.ignores_case, &nodes, source_path);
            match nodes.get(&key) {
                Some(Node::File { size }) => *size,
                _ => return Err(FileTransferError::NotFound),
            }
        };
        let added: Vec<PathBuf> = self
            .added_during_copy
            .lock()
            .unwrap()
            .iter()
            .filter(|(from, _)| from.as_path() == source_path)
            .map(|(_, added)| added.clone())
            .collect();
        for added_path in added {
            self.add_file(&added_path.to_string_lossy(), 1);
        }
        if !on_chunk(size) {
            return Err(FileTransferError::Cancelled);
        }
        let mut nodes = self.nodes.lock().unwrap();
        let key = resolve(self.ignores_case, &nodes, local_path(target)?);
        nodes.insert(key, Node::File { size });
        Ok(())
    }
}
