use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread;
use std::time::Duration;

use super::super::file_system::local_copy::{
    PARTIAL_FILE_MARKER, apply_copied_mode, commit_partial, copied_mode,
    create_private_partial_file, local_permission_mode, map_io_error, modified_millis,
    name_with_suffix, partial_path_for, random_suffix, set_modified_millis,
};
use super::super::folder_identity::folders_are_same;
use crate::domains::file_transfer::application::TransferFileSystemPort;
use crate::domains::file_transfer::domain::{EntryInfo, EntryKind, FileTransferError};
use crate::domains::remote_connections::application::{RemoteFilesPort, remove_remote_tree};
use crate::domains::remote_connections::domain::{RemoteNode, RemoteNodeKind, RemoteSessionError};
use crate::domains::shared_kernel::location::{ConnectionId, Location, RemotePath};

const MISSING_FILE_MESSAGE: &str = "The copy is incomplete";
const OVERSIZED_FILE_MESSAGE: &str = "The server sent more data than the file size it reported";
const NOT_A_FILE_MESSAGE: &str = "Only files can be copied with this operation";
const SPECIAL_FILE_MESSAGE: &str = "Special files cannot be copied";
const LOCAL_LOCATION_MESSAGE: &str = "A folder on this computer was sent to the server adapter";
const DIFFERENT_SERVERS_LINK_MESSAGE: &str = "Symbolic links can only be copied inside one server";
const BACKUP_MARKER: &str = ".fithuner-old-";
const DIRECTORY_REPLACED_MESSAGE: &str = "A folder is in the way of the file";
/// Permission bits of a partial file while it is written. The owner can always write it, so a read-only
/// source is still uploaded; the final bits are set after the last byte.
const PARTIAL_PERMISSIONS: u32 = 0o600;
/// The bits a download keeps from the server: no write for group and others, and nothing special.
const DOWNLOADED_PERMISSION_BITS: u32 = 0o755;
/// How often the copy between two servers checks for a cancel while one side is silent.
const WAIT_TICK: Duration = Duration::from_millis(500);
/// Chunks that may wait between the download and the upload of a copy between two servers.
const CHUNKS_IN_FLIGHT: usize = 8;

/// What a copy takes from its source: the size to check and the bits to keep before the file is put in place.
#[derive(Clone, Copy)]
struct SourceCopy {
    size_in_bytes: u64,
    permissions: Option<u32>,
    modified_at_millis: Option<u64>,
}

/// Transfers between this computer and a server, or between two servers through this computer.
/// Each copy is written beside its target and renamed when complete, so an interrupted copy
/// never leaves a file with the final name.
pub struct RemoteTransferFileSystem {
    files: Arc<dyn RemoteFilesPort>,
}

impl RemoteTransferFileSystem {
    pub fn new(files: Arc<dyn RemoteFilesPort>) -> Self {
        Self { files }
    }

    /// Downloads a server file into a local partial file, then renames it onto the target. The partial file
    /// is removed on every failure, including a failed rename.
    fn download_to_local(
        &self,
        connection_id: &ConnectionId,
        source: &RemotePath,
        target: &Path,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), FileTransferError> {
        let node = self.node_of_file(connection_id, source)?;
        let partial = partial_path_for(target);
        let result = self
            .write_partial_file(connection_id, source, target, &partial, &node, on_chunk)
            .and_then(|()| commit_partial(&partial, target));
        if result.is_err() {
            let _ = fs::remove_file(&partial);
        }
        result
    }

    fn write_partial_file(
        &self,
        connection_id: &ConnectionId,
        source: &RemotePath,
        target: &Path,
        partial: &Path,
        node: &RemoteNode,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), FileTransferError> {
        let mut file = create_private_partial_file(partial).map_err(map_io_error)?;
        let partial_name = partial
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let has_source_name =
            target.file_name().and_then(|name| name.to_str()) == source.file_name();
        if has_source_name {
            refuse_when_same_folder(self.name_visible_in_remote_folder(
                connection_id,
                source,
                &partial_name,
            ))?;
        }
        let mut written: u64 = 0;
        let mut write_error = None;
        let mut oversized = false;
        let downloaded =
            self.files.download(
                connection_id,
                source,
                &mut |chunk| match file.write_all(chunk) {
                    Ok(()) => {
                        written += chunk.len() as u64;
                        if written > node.size_in_bytes {
                            oversized = true;
                            return false;
                        }
                        on_chunk(chunk.len() as u64)
                    }
                    Err(error) => {
                        write_error = Some(error);
                        false
                    }
                },
            );
        if let Some(error) = write_error {
            return Err(map_io_error(error));
        }
        if oversized {
            return Err(FileTransferError::Refused(
                OVERSIZED_FILE_MESSAGE.to_owned(),
            ));
        }
        downloaded.map_err(map_session_error)?;
        check_size(written, node.size_in_bytes)?;
        file.flush().map_err(map_io_error)?;
        if let Some(millis) = node.modified_at_millis {
            set_modified_millis(&file, millis).map_err(map_io_error)?;
        }
        drop(file);
        let downloaded_mode = node
            .permissions
            .map(|mode| mode & DOWNLOADED_PERMISSION_BITS);
        apply_copied_mode(partial, downloaded_mode).map_err(map_io_error)
    }

    /// Uploads a local file into a new partial file on the server, then moves it onto the target.
    fn upload_from_local(
        &self,
        source: &Path,
        connection_id: &ConnectionId,
        target: &RemotePath,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), FileTransferError> {
        let metadata = fs::metadata(source).map_err(map_io_error)?;
        if metadata.is_dir() {
            return Err(FileTransferError::Refused(NOT_A_FILE_MESSAGE.to_owned()));
        }
        if !metadata.is_file() {
            return Err(FileTransferError::Refused(SPECIAL_FILE_MESSAGE.to_owned()));
        }
        let partial = partial_remote_path(target)?;
        self.files
            .create_file(connection_id, &partial, Some(PARTIAL_PERMISSIONS))
            .map_err(map_session_error)?;
        let source_copy = SourceCopy {
            size_in_bytes: metadata.len(),
            permissions: local_permission_mode(&metadata),
            modified_at_millis: modified_millis(&metadata),
        };
        let partial_name = partial.file_name().unwrap_or_default();
        let has_source_name =
            source.file_name().and_then(|name| name.to_str()) == target.file_name();
        let checked = if has_source_name {
            refuse_when_same_folder(local_name_visible_beside(source, partial_name))
        } else {
            Ok(())
        };
        let uploaded = checked.and_then(|()| {
            File::open(source)
                .map_err(map_io_error)
                .and_then(|mut input| {
                    self.files
                        .upload(connection_id, &partial, &mut input, &mut |bytes| {
                            on_chunk(bytes)
                        })
                        .map_err(map_session_error)
                })
        });
        self.finish_remote_partial(connection_id, &partial, target, source_copy, uploaded)
    }

    /// Copies a server file to another server through this computer. The download runs on its own thread and
    /// hands its chunks over a bounded channel, so only a few chunks are held in memory. Both sides are
    /// stopped at the next tick when the other one ends or a cancel is asked.
    fn copy_between_servers(
        &self,
        source_connection: &ConnectionId,
        source: &RemotePath,
        target_connection: &ConnectionId,
        target: &RemotePath,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), FileTransferError> {
        let node = self.node_of_file(source_connection, source)?;
        let partial = partial_remote_path(target)?;
        self.files
            .create_file(target_connection, &partial, Some(PARTIAL_PERMISSIONS))
            .map_err(map_session_error)?;
        let source_copy = SourceCopy {
            size_in_bytes: node.size_in_bytes,
            permissions: node.permissions.map(copied_mode),
            modified_at_millis: node.modified_at_millis,
        };
        let partial_name = partial.file_name().unwrap_or_default();
        let checked = if source.file_name() == target.file_name() {
            refuse_when_same_folder(self.name_visible_in_remote_folder(
                source_connection,
                source,
                partial_name,
            ))
        } else {
            Ok(())
        };
        let written = checked.and_then(|()| {
            let (sender, receiver) = mpsc::sync_channel::<Vec<u8>>(CHUNKS_IN_FLIGHT);
            let stop = Arc::new(AtomicBool::new(false));
            let download_stop = Arc::clone(&stop);
            let files = Arc::clone(&self.files);
            let expected_size = node.size_in_bytes;
            thread::scope(|scope| {
                let download = scope.spawn(move || {
                    let mut sent: u64 = 0;
                    let mut oversized = false;
                    let result = files.download(source_connection, source, &mut |chunk| {
                        if chunk.is_empty() {
                            return !download_stop.load(Ordering::Relaxed);
                        }
                        sent += chunk.len() as u64;
                        if sent > expected_size {
                            oversized = true;
                            return false;
                        }
                        sender.send(chunk.to_vec()).is_ok()
                    });
                    if oversized {
                        Err(RemoteSessionError::Unexpected(
                            OVERSIZED_FILE_MESSAGE.to_owned(),
                        ))
                    } else {
                        result
                    }
                });
                let mut reader = ChunkReceiver {
                    chunks: receiver,
                    current: Vec::new(),
                    position: 0,
                };
                let uploaded =
                    self.files
                        .upload(target_connection, &partial, &mut reader, &mut |bytes| {
                            on_chunk(bytes)
                        });
                stop.store(true, Ordering::Relaxed);
                drop(reader);
                let downloaded = download
                    .join()
                    .unwrap_or(Err(RemoteSessionError::Unexpected(
                        "the download stopped unexpectedly".to_owned(),
                    )));
                uploaded.and(downloaded).map_err(map_session_error)
            })
        });
        self.finish_remote_partial(target_connection, &partial, target, source_copy, written)
    }

    /// Checks the size of a finished partial file, keeps the source's bits, then puts it in place. Any failure
    /// removes the partial file.
    fn finish_remote_partial(
        &self,
        connection_id: &ConnectionId,
        partial: &RemotePath,
        target: &RemotePath,
        source: SourceCopy,
        written: Result<(), FileTransferError>,
    ) -> Result<(), FileTransferError> {
        let placed = written.and_then(|()| {
            let stored = self.node_of_file(connection_id, partial)?;
            check_size(stored.size_in_bytes, source.size_in_bytes)?;
            self.keep_source_attributes(connection_id, partial, source);
            self.place_remote_file(connection_id, partial, target)
        });
        if placed.is_err() {
            let _ = self.files.remove_file(connection_id, partial);
        }
        placed
    }

    /// Sets the bits and the modified time of the copy. A server that refuses the change keeps the copy, since
    /// its content is complete either way.
    fn keep_source_attributes(
        &self,
        connection_id: &ConnectionId,
        partial: &RemotePath,
        source: SourceCopy,
    ) {
        let modified_at_seconds = source
            .modified_at_millis
            .and_then(|millis| u32::try_from(millis / 1000).ok());
        let _ = self.files.set_attributes(
            connection_id,
            partial,
            source.permissions,
            modified_at_seconds,
        );
    }

    /// Moves a complete partial file onto the target. A new name is a plain rename. An existing file is
    /// replaced in one step when the server can, and otherwise through a backup that is restored if the
    /// second rename fails.
    fn place_remote_file(
        &self,
        connection_id: &ConnectionId,
        partial: &RemotePath,
        target: &RemotePath,
    ) -> Result<(), FileTransferError> {
        let existing = match self.files.node_info(connection_id, target) {
            Ok(existing) => existing,
            Err(RemoteSessionError::NotFound) => {
                return self
                    .files
                    .rename_if_absent(connection_id, partial, target)
                    .map_err(map_session_error);
            }
            Err(error) => return Err(map_session_error(error)),
        };
        if existing.kind == RemoteNodeKind::Directory {
            return Err(FileTransferError::Refused(
                DIRECTORY_REPLACED_MESSAGE.to_owned(),
            ));
        }
        if self.files.has_posix_rename(connection_id) {
            return self
                .files
                .posix_rename(connection_id, partial, target)
                .map_err(map_session_error);
        }
        let backup = sibling_path(target, BACKUP_MARKER)?;
        if let Err(error) = self.files.rename_if_absent(connection_id, target, &backup) {
            return Err(self.settle_unknown_backup(connection_id, target, &backup, error));
        }
        if let Err(error) = self.files.rename_if_absent(connection_id, partial, target) {
            let restored = self.files.rename_if_absent(connection_id, &backup, target);
            return Err(match restored {
                Ok(()) => map_session_error(error),
                Err(_) => FileTransferError::Refused(format!(
                    "{error}; the original file is kept as {}",
                    backup.as_str()
                )),
            });
        }
        // The new file is in place; a backup that cannot be removed only leaves a spare file behind.
        let _ = self.files.remove_file(connection_id, &backup);
        Ok(())
    }

    /// The first rename of a replace failed, but it may have happened before the answer was lost. When the
    /// target is gone and the backup is there, the backup goes back to the target.
    fn settle_unknown_backup(
        &self,
        connection_id: &ConnectionId,
        target: &RemotePath,
        backup: &RemotePath,
        error: RemoteSessionError,
    ) -> FileTransferError {
        let target_missing = matches!(
            self.files.node_info(connection_id, target),
            Err(RemoteSessionError::NotFound)
        );
        let backup_present = self.files.node_info(connection_id, backup).is_ok();
        if target_missing
            && backup_present
            && let Err(restore_error) = self.files.rename_if_absent(connection_id, backup, target)
        {
            return FileTransferError::Refused(format!(
                "{restore_error}; the original file is kept as {}",
                backup.as_str()
            ));
        }
        map_session_error(error)
    }

    /// True when a name exists in the folder of a server source. Any answer other than NotFound is an error.
    fn name_visible_in_remote_folder(
        &self,
        connection_id: &ConnectionId,
        source: &RemotePath,
        name: &str,
    ) -> Result<bool, FileTransferError> {
        let Some(parent) = source.parent() else {
            return Ok(false);
        };
        let sibling = parent.join(name).map_err(FileTransferError::from)?;
        match self.files.node_info(connection_id, &sibling) {
            Ok(_) => Ok(true),
            Err(RemoteSessionError::NotFound) => Ok(false),
            Err(error) => Err(map_session_error(error)),
        }
    }

    fn node_of_file(
        &self,
        connection_id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemoteNode, FileTransferError> {
        let node = self
            .files
            .node_info(connection_id, path)
            .map_err(map_session_error)?;
        match node.kind {
            RemoteNodeKind::Directory => {
                Err(FileTransferError::Refused(NOT_A_FILE_MESSAGE.to_owned()))
            }
            RemoteNodeKind::Other => {
                Err(FileTransferError::Refused(SPECIAL_FILE_MESSAGE.to_owned()))
            }
            RemoteNodeKind::File | RemoteNodeKind::Symlink => Ok(node),
        }
    }
}

/// Reads the chunks the download thread sends. Silence for a tick is a `WouldBlock` error, so the upload
/// can see a cancel. A closed channel is the end of the data.
struct ChunkReceiver {
    chunks: Receiver<Vec<u8>>,
    current: Vec<u8>,
    position: usize,
}

impl Read for ChunkReceiver {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if self.position == self.current.len() {
            match self.chunks.recv_timeout(WAIT_TICK) {
                Ok(chunk) => {
                    self.current = chunk;
                    self.position = 0;
                }
                Err(RecvTimeoutError::Timeout) => {
                    return Err(io::Error::from(io::ErrorKind::WouldBlock));
                }
                Err(RecvTimeoutError::Disconnected) => return Ok(0),
            }
        }
        let available = &self.current[self.position..];
        let count = available.len().min(buffer.len());
        buffer[..count].copy_from_slice(&available[..count]);
        self.position += count;
        Ok(count)
    }
}

/// True when the partial file of a local copy is visible in the folder of a local source, which makes
/// both one folder. Any answer other than NotFound is an error.
fn local_name_visible_beside(source: &Path, name: &str) -> Result<bool, FileTransferError> {
    let Some(parent) = source.parent() else {
        return Ok(false);
    };
    match fs::symlink_metadata(parent.join(name)) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(map_io_error(error)),
    }
}

/// Only asked when the target has the name of the source; under another name the source is never replaced.
/// Refuses a copy whose partial file shows up in the folder of its source: source and target are then one
/// folder, and finishing the copy would replace the source with itself.
fn refuse_when_same_folder(seen: Result<bool, FileTransferError>) -> Result<(), FileTransferError> {
    match seen {
        Ok(false) => Ok(()),
        Ok(true) => Err(FileTransferError::SameFolder),
        Err(error) => Err(error),
    }
}

impl TransferFileSystemPort for RemoteTransferFileSystem {
    fn entry_info(&self, location: &Location) -> Result<EntryInfo, FileTransferError> {
        let (connection_id, path) = remote_parts(location)?;
        let node = self
            .files
            .node_info(connection_id, path)
            .map_err(map_session_error)?;
        let (kind, size_in_bytes) = match node.kind {
            RemoteNodeKind::File => (EntryKind::File, node.size_in_bytes),
            RemoteNodeKind::Other => (EntryKind::File, 0),
            RemoteNodeKind::Directory => (EntryKind::Directory, 0),
            RemoteNodeKind::Symlink => (EntryKind::Symlink, 0),
        };
        Ok(EntryInfo {
            kind,
            size_in_bytes,
            modified_at_millis: node.modified_at_millis,
        })
    }

    fn exists(&self, location: &Location) -> Result<bool, FileTransferError> {
        let (connection_id, path) = remote_parts(location)?;
        match self.files.node_info(connection_id, path) {
            Ok(_) => Ok(true),
            Err(RemoteSessionError::NotFound) => Ok(false),
            Err(error) => Err(map_session_error(error)),
        }
    }

    fn read_children(&self, directory: &Location) -> Result<Vec<Location>, FileTransferError> {
        let (connection_id, path) = remote_parts(directory)?;
        self.files
            .list_names(connection_id, path)
            .map_err(map_session_error)?
            .iter()
            .map(|name| directory.join(name).map_err(FileTransferError::from))
            .collect()
    }

    fn canonicalize(&self, location: &Location) -> Result<Location, FileTransferError> {
        let (connection_id, path) = remote_parts(location)?;
        let canonical = self
            .files
            .canonicalize(connection_id, path)
            .map_err(map_session_error)?;
        Ok(Location::Remote {
            connection_id: connection_id.clone(),
            path: canonical,
        })
    }

    /// OpenSSH answers a folder that already exists with a generic failure, so the folder is looked at
    /// before the error is reported.
    fn create_directory(&self, location: &Location) -> Result<(), FileTransferError> {
        let (connection_id, path) = remote_parts(location)?;
        match self.files.create_directory(connection_id, path) {
            Ok(()) => Ok(()),
            Err(error) => match self.files.node_info(connection_id, path) {
                Ok(node) if node.kind == RemoteNodeKind::Directory => Ok(()),
                _ => Err(map_session_error(error)),
            },
        }
    }

    /// Renames only inside one server and never over an existing entry. Everything else is a copy.
    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileTransferError> {
        match (from, to) {
            (
                Location::Remote {
                    connection_id: from_connection,
                    path: from_path,
                },
                Location::Remote {
                    connection_id: to_connection,
                    path: to_path,
                },
            ) if from_connection == to_connection => self
                .files
                .rename_if_absent(from_connection, from_path, to_path)
                .map_err(map_session_error),
            _ => Err(FileTransferError::CrossesDevices),
        }
    }

    fn remove_entry(&self, location: &Location) -> Result<(), FileTransferError> {
        let (connection_id, path) = remote_parts(location)?;
        remove_remote_tree(self.files.as_ref(), connection_id, path).map_err(map_session_error)
    }

    fn remove_empty_directory(&self, location: &Location) -> Result<(), FileTransferError> {
        let (connection_id, path) = remote_parts(location)?;
        self.files
            .remove_directory(connection_id, path)
            .map_err(map_session_error)
    }

    fn copy_symlink(&self, source: &Location, target: &Location) -> Result<(), FileTransferError> {
        match (source, target) {
            (
                Location::Remote {
                    connection_id: source_connection,
                    path: source_path,
                },
                Location::Remote {
                    connection_id: target_connection,
                    path: target_path,
                },
            ) if source_connection == target_connection => {
                let link_text = self
                    .files
                    .read_link(source_connection, source_path)
                    .map_err(map_session_error)?;
                self.files
                    .create_link(target_connection, &link_text, target_path)
                    .map_err(map_session_error)
            }
            _ => Err(FileTransferError::Refused(
                DIFFERENT_SERVERS_LINK_MESSAGE.to_owned(),
            )),
        }
    }

    fn copy_file(
        &self,
        source: &Location,
        target: &Location,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), FileTransferError> {
        match (source, target) {
            (
                Location::Remote {
                    connection_id,
                    path,
                },
                Location::Local(local_target),
            ) => self.download_to_local(connection_id, path, local_target, on_chunk),
            (
                Location::Local(local_source),
                Location::Remote {
                    connection_id,
                    path,
                },
            ) => self.upload_from_local(local_source, connection_id, path, on_chunk),
            (
                Location::Remote {
                    connection_id: source_connection,
                    path: source_path,
                },
                Location::Remote {
                    connection_id: target_connection,
                    path: target_path,
                },
            ) => self.copy_between_servers(
                source_connection,
                source_path,
                target_connection,
                target_path,
                on_chunk,
            ),
            (Location::Local(_), Location::Local(_)) => Err(FileTransferError::Unexpected(
                LOCAL_LOCATION_MESSAGE.to_owned(),
            )),
        }
    }

    fn is_same_folder(
        &self,
        source: &Location,
        target: &Location,
    ) -> Result<bool, FileTransferError> {
        folders_are_same(self, source, self, target)
    }
}

fn remote_parts(location: &Location) -> Result<(&ConnectionId, &RemotePath), FileTransferError> {
    match location {
        Location::Remote {
            connection_id,
            path,
        } => Ok((connection_id, path)),
        Location::Local(_) => Err(FileTransferError::Unexpected(
            LOCAL_LOCATION_MESSAGE.to_owned(),
        )),
    }
}

fn check_size(actual: u64, expected: u64) -> Result<(), FileTransferError> {
    if actual == expected {
        Ok(())
    } else {
        Err(FileTransferError::Refused(MISSING_FILE_MESSAGE.to_owned()))
    }
}

/// `<name>.fithuner-part-<random>` in the folder of the target, for a file that is still being copied.
fn partial_remote_path(target: &RemotePath) -> Result<RemotePath, FileTransferError> {
    sibling_path(target, PARTIAL_FILE_MARKER)
}

/// A sibling of the target named after it, with the marker and a random suffix. The name is shortened
/// when needed so that the whole name fits the limit of a file name.
fn sibling_path(target: &RemotePath, marker: &str) -> Result<RemotePath, FileTransferError> {
    let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else {
        return Err(FileTransferError::NotFound);
    };
    let sibling = name_with_suffix(name, &format!("{marker}{}", random_suffix()));
    parent.join(&sibling).map_err(FileTransferError::from)
}

fn map_session_error(error: RemoteSessionError) -> FileTransferError {
    match error {
        RemoteSessionError::NotConnected => FileTransferError::NotConnected,
        RemoteSessionError::NotFound => FileTransferError::NotFound,
        RemoteSessionError::PermissionDenied => FileTransferError::PermissionDenied,
        RemoteSessionError::AlreadyExists => FileTransferError::AlreadyExists,
        RemoteSessionError::Cancelled => FileTransferError::Cancelled,
        other => FileTransferError::Refused(other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;
    use crate::domains::file_transfer::application::{
        ConflictResolverPort, TransferEntries, TransferEntriesUseCase, TransferProgressPort,
    };
    use crate::domains::file_transfer::domain::{
        CancellationToken, ConflictDecision, ConflictResolution, TransferConflict, TransferMode,
        TransferOutcome, TransferProgress, TransferRequest,
    };
    use crate::domains::file_transfer::infrastructure::{
        RoutingTransferFileSystem, StdTransferFileSystem,
    };
    use crate::domains::remote_connections::application::testing::FakeRemoteFiles;

    struct AlwaysAnswer(ConflictResolution);

    impl ConflictResolverPort for AlwaysAnswer {
        fn resolve(&self, _conflict: &TransferConflict) -> ConflictDecision {
            ConflictDecision {
                resolution: self.0,
                apply_to_all: true,
            }
        }
    }

    struct CancelOnFirstReport(CancellationToken);

    impl TransferProgressPort for CancelOnFirstReport {
        fn report(&self, _progress: &TransferProgress) {
            self.0.cancel();
        }
    }

    struct IgnoreProgress;

    impl TransferProgressPort for IgnoreProgress {
        fn report(&self, _progress: &TransferProgress) {}
    }

    fn server(text: &str) -> Location {
        Location::parse(&format!("remote://nas{text}")).unwrap()
    }

    fn other_server(text: &str) -> Location {
        Location::parse(&format!("remote://backup{text}")).unwrap()
    }

    fn on_disk(path: &Path) -> Location {
        Location::from(path.to_path_buf())
    }

    fn connection() -> ConnectionId {
        ConnectionId::parse("nas").unwrap()
    }

    fn remote_path(text: &str) -> RemotePath {
        RemotePath::parse(text).unwrap()
    }

    fn system(files: &Arc<FakeRemoteFiles>) -> Arc<dyn TransferFileSystemPort> {
        Arc::new(RoutingTransferFileSystem::new(
            Arc::new(StdTransferFileSystem),
            Arc::new(RemoteTransferFileSystem::new(files.clone())),
        ))
    }

    fn run(
        files: &Arc<FakeRemoteFiles>,
        mode: TransferMode,
        sources: Vec<Location>,
        destination: Location,
        resolution: ConflictResolution,
        progress: &dyn TransferProgressPort,
        cancellation: &CancellationToken,
    ) -> TransferOutcome {
        TransferEntries::new(system(files))
            .execute(
                TransferRequest {
                    sources,
                    destination_directory: destination,
                    mode,
                },
                progress,
                &AlwaysAnswer(resolution),
                cancellation,
            )
            .unwrap()
    }

    fn copy(
        files: &Arc<FakeRemoteFiles>,
        sources: Vec<Location>,
        destination: Location,
    ) -> TransferOutcome {
        run(
            files,
            TransferMode::Copy,
            sources,
            destination,
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        )
    }

    fn partial_files_on_server(files: &FakeRemoteFiles) -> usize {
        files
            .paths()
            .iter()
            .filter(|path| path.contains(PARTIAL_FILE_MARKER))
            .count()
    }

    fn partial_files_on_disk(directory: &Path) -> usize {
        fs::read_dir(directory)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .contains(PARTIAL_FILE_MARKER)
            })
            .count()
    }

    fn bytes(length: usize) -> Vec<u8> {
        (0..length).map(|index| (index % 251) as u8).collect()
    }

    #[test]
    fn uploads_a_local_file_with_equal_content_and_no_partial_name_left() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("a.bin");
        fs::write(&source, bytes(5 * 1024 + 7)).unwrap();

        let outcome = copy(&files, vec![on_disk(&source)], server("/dest"));

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/a.bin"), Some(bytes(5 * 1024 + 7)));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[test]
    fn downloads_a_server_file_with_equal_content_and_no_partial_file_left() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_file("/src/empty.bin", b"");
        files.add_file("/src/big.bin", &bytes(3000));
        let directory = tempfile::tempdir().unwrap();

        let outcome = copy(
            &files,
            vec![server("/src/empty.bin"), server("/src/big.bin")],
            on_disk(directory.path()),
        );

        assert!(outcome.failed.is_empty());
        assert_eq!(fs::read(directory.path().join("empty.bin")).unwrap(), b"");
        assert_eq!(
            fs::read(directory.path().join("big.bin")).unwrap(),
            bytes(3000)
        );
        assert_eq!(partial_files_on_disk(directory.path()), 0);
    }

    #[test]
    fn copies_a_file_between_two_servers_through_this_computer() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        files.add_file("/src.bin", &bytes(2500));

        let outcome = copy(&files, vec![other_server("/src.bin")], server("/dest"));

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/src.bin"), Some(bytes(2500)));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[test]
    fn a_cancelled_upload_leaves_no_partial_file_on_the_server() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("big.bin");
        fs::write(&source, bytes(20 * 1024)).unwrap();
        let cancellation = CancellationToken::default();

        let outcome = run(
            &files,
            TransferMode::Copy,
            vec![on_disk(&source)],
            server("/dest"),
            ConflictResolution::Replace,
            &CancelOnFirstReport(cancellation.clone()),
            &cancellation,
        );

        assert!(outcome.cancelled);
        assert!(!files.contains("/dest/big.bin"));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[test]
    fn a_cancelled_download_leaves_no_partial_file_on_this_computer() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/big.bin", &bytes(20 * 1024));
        let directory = tempfile::tempdir().unwrap();
        let cancellation = CancellationToken::default();

        let outcome = run(
            &files,
            TransferMode::Copy,
            vec![server("/big.bin")],
            on_disk(directory.path()),
            ConflictResolution::Replace,
            &CancelOnFirstReport(cancellation.clone()),
            &cancellation,
        );

        assert!(outcome.cancelled);
        assert!(!directory.path().join("big.bin").exists());
        assert_eq!(partial_files_on_disk(directory.path()), 0);
    }

    #[test]
    fn replacing_a_server_file_keeps_the_new_content_and_leaves_no_backup() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        files.add_file("/dest/a.txt", b"old");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("a.txt");
        fs::write(&source, "new").unwrap();

        let outcome = run(
            &files,
            TransferMode::Copy,
            vec![on_disk(&source)],
            server("/dest"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/a.txt"), Some(b"new".to_vec()));
        assert_eq!(
            files.paths().len(),
            3,
            "only /, /dest and the new file remain"
        );
    }

    #[test]
    fn replacing_on_a_server_with_posix_rename_is_one_step_and_leaves_no_backup() {
        let files = Arc::new(FakeRemoteFiles::default().with_posix_rename());
        files.add_directory("/dest");
        files.add_file("/dest/a.txt", b"old");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("a.txt");
        fs::write(&source, "new").unwrap();

        let outcome = run(
            &files,
            TransferMode::Copy,
            vec![on_disk(&source)],
            server("/dest"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/a.txt"), Some(b"new".to_vec()));
        assert_eq!(files.paths().len(), 3);
    }

    #[test]
    fn a_refused_second_rename_puts_the_original_file_back() {
        let files = Arc::new(FakeRemoteFiles::default().fails_next_rename_onto("/dest/a.txt"));
        files.add_directory("/dest");
        files.add_file("/dest/a.txt", b"old");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("a.txt");
        fs::write(&source, "new").unwrap();

        let outcome = run(
            &files,
            TransferMode::Copy,
            vec![on_disk(&source)],
            server("/dest"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(files.content("/dest/a.txt"), Some(b"old".to_vec()));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[test]
    fn a_lost_connection_fails_the_current_file_and_skips_the_rest() {
        let files = Arc::new(FakeRemoteFiles::default().cut_after_bytes(1500));
        files.add_directory("/src");
        files.add_file("/src/a.bin", &bytes(3000));
        files.add_file("/src/b.bin", &bytes(10));
        let directory = tempfile::tempdir().unwrap();

        let outcome = copy(
            &files,
            vec![server("/src/a.bin"), server("/src/b.bin")],
            on_disk(directory.path()),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(outcome.failed[0].1, FileTransferError::NotConnected);
        assert!(!files.is_connected());
        assert!(!directory.path().join("b.bin").exists());
        assert!(!directory.path().join("a.bin").exists());
        assert_eq!(partial_files_on_disk(directory.path()), 0);
    }

    #[test]
    fn a_move_keeps_the_source_folder_when_a_child_is_skipped() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_file("/src/a.txt", b"source");
        files.add_directory("/dest");
        files.add_directory("/dest/src");
        files.add_file("/dest/src/a.txt", b"existing");

        let outcome = run(
            &files,
            TransferMode::Move,
            vec![server("/src")],
            server("/dest"),
            ConflictResolution::Skip,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.skipped.len(), 1);
        assert_eq!(files.content("/src/a.txt"), Some(b"source".to_vec()));
    }

    #[test]
    fn a_move_between_servers_deletes_the_source_only_after_the_copy() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        files.add_file("/moved.bin", &bytes(4000));

        let outcome = run(
            &files,
            TransferMode::Move,
            vec![other_server("/moved.bin")],
            server("/dest"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/moved.bin"), Some(bytes(4000)));
        assert!(!files.contains("/moved.bin"));
    }

    #[test]
    fn a_link_is_copied_inside_one_server() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_link("/src/link", "/outside/target");
        files.add_directory("/dest");

        let outcome = copy(&files, vec![server("/src")], server("/dest"));

        assert!(outcome.failed.is_empty());
        let copied = files
            .read_link(&connection(), &remote_path("/dest/src/link"))
            .unwrap();
        assert_eq!(copied, "/outside/target");
    }

    #[test]
    fn a_link_is_refused_across_systems_and_a_move_keeps_its_source() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_link("/src/link", "/outside/target");
        let directory = tempfile::tempdir().unwrap();

        let outcome = run(
            &files,
            TransferMode::Move,
            vec![server("/src")],
            on_disk(directory.path()),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert!(files.contains("/src/link"));
    }

    #[test]
    fn a_move_keeps_a_folder_whose_listing_has_a_name_it_cannot_represent() {
        let files = Arc::new(FakeRemoteFiles::default().lists_unrepresentable_name_in("/src"));
        files.add_directory("/src");
        files.add_file("/src/a.txt", b"a");
        let directory = tempfile::tempdir().unwrap();

        let outcome = run(
            &files,
            TransferMode::Move,
            vec![server("/src")],
            on_disk(directory.path()),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(
            outcome.failed[0].1,
            FileTransferError::Refused(RemoteSessionError::UnrepresentableName.to_string())
        );
        assert!(files.contains("/src/a.txt"));
    }

    #[test]
    fn moving_a_file_onto_itself_through_another_connection_keeps_it() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_file("/src/a.txt", b"keep");

        let outcome = run(
            &files,
            TransferMode::Move,
            vec![server("/src/a.txt")],
            other_server("/src"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(outcome.failed[0].1, FileTransferError::SameFolder);
        assert_eq!(files.content("/src/a.txt"), Some(b"keep".to_vec()));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[cfg(unix)]
    #[test]
    fn uploading_a_link_over_a_server_file_never_deletes_the_file() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        files.add_file("/dest/a.txt", b"keep");
        let directory = tempfile::tempdir().unwrap();
        let link = directory.path().join("a.txt");
        std::os::unix::fs::symlink("elsewhere", &link).unwrap();

        let outcome = copy(&files, vec![on_disk(&link)], server("/dest"));

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(files.content("/dest/a.txt"), Some(b"keep".to_vec()));
    }

    #[test]
    fn keeping_both_through_another_connection_makes_a_second_copy() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_file("/src/a.txt", b"keep");

        let outcome = run(
            &files,
            TransferMode::Copy,
            vec![server("/src/a.txt")],
            other_server("/src"),
            ConflictResolution::KeepBoth,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/src/a.txt"), Some(b"keep".to_vec()));
        assert_eq!(files.content("/src/a (2).txt"), Some(b"keep".to_vec()));
    }

    #[test]
    fn moving_a_folder_with_files_onto_itself_through_another_connection_keeps_everything() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_file("/src/a.txt", b"a");
        files.add_directory("/src/sub");
        files.add_file("/src/sub/b.txt", b"b");

        let outcome = run(
            &files,
            TransferMode::Move,
            vec![server("/src")],
            other_server("/"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(outcome.failed[0].1, FileTransferError::SameFolder);
        assert_eq!(files.content("/src/a.txt"), Some(b"a".to_vec()));
        assert_eq!(files.content("/src/sub/b.txt"), Some(b"b".to_vec()));
        assert!(
            files
                .paths()
                .iter()
                .all(|path| !path.contains(".fithuner-same-folder-"))
        );
    }

    #[test]
    fn moving_an_empty_folder_onto_itself_through_another_connection_keeps_it() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");

        let outcome = run(
            &files,
            TransferMode::Move,
            vec![server("/src")],
            other_server("/"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(outcome.failed[0].1, FileTransferError::SameFolder);
        assert!(files.contains("/src"));
    }

    #[test]
    fn copying_a_folder_into_itself_through_another_connection_stops_at_the_depth_limit() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/a");
        files.add_file("/a/x.txt", b"x");

        let outcome = copy(&files, vec![server("/a")], other_server("/a"));

        assert!(outcome.failed.iter().any(|(_, error)| matches!(
            error,
            FileTransferError::Refused(message) if message.contains("nest too deeply")
        )));
        assert_eq!(files.content("/a/x.txt"), Some(b"x".to_vec()));
    }

    #[test]
    fn copying_a_folder_into_an_existing_folder_merges_into_it() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_file("/src/a.txt", b"a");
        files.add_directory("/dest");
        files.add_directory("/dest/src");
        files.add_file("/dest/src/b.txt", b"b");

        let outcome = copy(&files, vec![server("/src")], server("/dest"));

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/src/a.txt"), Some(b"a".to_vec()));
        assert_eq!(files.content("/dest/src/b.txt"), Some(b"b".to_vec()));
    }

    #[test]
    fn a_failed_rename_of_a_download_removes_its_partial_file() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_file("/a.bin", &bytes(100));
        let directory = tempfile::tempdir().unwrap();
        let target = directory.path().join("a.bin");
        fs::create_dir(&target).unwrap();
        let transfers = RemoteTransferFileSystem::new(files.clone());

        let error = transfers
            .copy_file(&server("/a.bin"), &on_disk(&target), &mut |_| true)
            .unwrap_err();

        // Windows reports a rename onto a folder as a refused access, the other systems as another error.
        assert!(matches!(
            error,
            FileTransferError::Unexpected(_) | FileTransferError::PermissionDenied
        ));
        assert!(target.is_dir());
        assert_eq!(partial_files_on_disk(directory.path()), 0);
    }

    #[cfg(unix)]
    #[test]
    fn a_download_keeps_the_server_mode_without_write_for_group_and_others() {
        use std::os::unix::fs::PermissionsExt;

        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_file("/src/open.txt", b"open");
        files
            .set_attributes(
                &connection(),
                &remote_path("/src/open.txt"),
                Some(0o777),
                None,
            )
            .unwrap();
        let directory = tempfile::tempdir().unwrap();

        let outcome = copy(
            &files,
            vec![server("/src/open.txt")],
            on_disk(directory.path()),
        );

        assert!(outcome.failed.is_empty());
        let mode = fs::metadata(directory.path().join("open.txt"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o755);
    }

    #[cfg(unix)]
    #[test]
    fn a_read_only_file_is_uploaded_and_keeps_its_mode() {
        use std::os::unix::fs::PermissionsExt;

        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("object");
        fs::write(&source, bytes(300)).unwrap();
        fs::set_permissions(&source, fs::Permissions::from_mode(0o444)).unwrap();

        let outcome = copy(&files, vec![on_disk(&source)], server("/dest"));

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/object"), Some(bytes(300)));
        assert_eq!(files.permissions("/dest/object"), Some(0o444));
    }

    #[cfg(unix)]
    #[test]
    fn a_copy_never_keeps_setuid_setgid_or_sticky_bits() {
        use std::os::unix::fs::PermissionsExt;

        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("tool");
        fs::write(&source, "tool").unwrap();
        fs::set_permissions(&source, fs::Permissions::from_mode(0o4755)).unwrap();

        let outcome = copy(&files, vec![on_disk(&source)], server("/dest"));

        assert!(outcome.failed.is_empty());
        assert_eq!(files.permissions("/dest/tool"), Some(0o755));
    }

    #[test]
    fn a_server_that_refuses_attribute_changes_still_gets_the_whole_copy() {
        let files = Arc::new(FakeRemoteFiles::default().refuses_attribute_changes());
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("a.bin");
        fs::write(&source, bytes(700)).unwrap();

        let outcome = copy(&files, vec![on_disk(&source)], server("/dest"));

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content("/dest/a.bin"), Some(bytes(700)));
    }

    #[test]
    fn a_special_file_is_refused_for_a_download_and_is_not_created() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_special_file("/src/pipe");
        let directory = tempfile::tempdir().unwrap();

        let outcome = copy(&files, vec![server("/src/pipe")], on_disk(directory.path()));

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(
            outcome.failed[0].1,
            FileTransferError::Refused(SPECIAL_FILE_MESSAGE.to_owned())
        );
        assert!(!directory.path().join("pipe").exists());
    }

    #[test]
    fn a_special_file_on_a_server_can_be_deleted_as_a_file() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/src");
        files.add_special_file("/src/pipe");
        let transfers = RemoteTransferFileSystem::new(files.clone());

        transfers.remove_entry(&server("/src/pipe")).unwrap();

        assert!(!files.contains("/src/pipe"));
    }

    #[cfg(unix)]
    #[test]
    fn a_local_fifo_is_refused_for_an_upload_before_it_is_opened() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();
        let fifo = directory.path().join("fifo");
        let made = std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .unwrap();
        assert!(made.success());
        let transfers = RemoteTransferFileSystem::new(files.clone());

        let error = transfers
            .copy_file(&on_disk(&fifo), &server("/dest/fifo"), &mut |_| true)
            .unwrap_err();

        assert_eq!(
            error,
            FileTransferError::Refused(SPECIAL_FILE_MESSAGE.to_owned())
        );
        assert!(!files.contains("/dest/fifo"));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[test]
    fn a_server_that_sends_more_than_it_announced_is_stopped_at_once() {
        let files = Arc::new(FakeRemoteFiles::default().announces_size("/src/big.bin", 1000));
        files.add_directory("/src");
        files.add_file("/src/big.bin", &bytes(3000));
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();

        let outcome = copy(
            &files,
            vec![server("/src/big.bin")],
            on_disk(directory.path()),
        );
        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(
            outcome.failed[0].1,
            FileTransferError::Refused(OVERSIZED_FILE_MESSAGE.to_owned())
        );
        assert!(!directory.path().join("big.bin").exists());
        assert_eq!(partial_files_on_disk(directory.path()), 0);

        let between = copy(&files, vec![server("/src/big.bin")], server("/dest"));
        assert_eq!(between.failed.len(), 1);
        assert!(!files.contains("/dest/big.bin"));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[test]
    fn partial_and_backup_names_stay_within_the_name_limit() {
        let long_ascii = "a".repeat(250);
        let long_multi_byte = "\u{e9}".repeat(125);

        for name in [long_ascii, long_multi_byte] {
            let target = remote_path(&format!("/dest/{name}"));
            for marker in [PARTIAL_FILE_MARKER, BACKUP_MARKER] {
                let sibling = sibling_path(&target, marker).unwrap();
                let sibling_name = sibling.file_name().unwrap();
                assert!(sibling_name.len() <= 255, "{} bytes", sibling_name.len());
                assert!(sibling_name.contains(marker));
            }
        }
    }

    #[test]
    fn a_250_byte_name_is_uploaded_and_leaves_no_partial_name() {
        let files = Arc::new(FakeRemoteFiles::default());
        files.add_directory("/dest");
        let directory = tempfile::tempdir().unwrap();
        let name = "b".repeat(250);
        let source = directory.path().join(&name);
        fs::write(&source, bytes(64)).unwrap();

        let outcome = copy(&files, vec![on_disk(&source)], server("/dest"));

        assert!(outcome.failed.is_empty());
        assert_eq!(files.content(&format!("/dest/{name}")), Some(bytes(64)));
        assert_eq!(partial_files_on_server(&files), 0);
    }

    #[test]
    fn a_timed_out_move_of_the_old_file_puts_it_back_when_the_target_is_missing() {
        let files = Arc::new(FakeRemoteFiles::default().times_out_after_moving_from("/dest/a.txt"));
        files.add_directory("/dest");
        files.add_file("/dest/a.txt", b"old");
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("a.txt");
        fs::write(&source, "new").unwrap();

        let outcome = run(
            &files,
            TransferMode::Copy,
            vec![on_disk(&source)],
            server("/dest"),
            ConflictResolution::Replace,
            &IgnoreProgress,
            &CancellationToken::default(),
        );

        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(files.content("/dest/a.txt"), Some(b"old".to_vec()));
        assert_eq!(
            files.paths().len(),
            3,
            "only /, /dest and the original remain"
        );
    }
}
