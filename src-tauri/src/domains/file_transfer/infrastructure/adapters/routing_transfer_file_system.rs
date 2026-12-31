use std::sync::Arc;

use super::folder_identity::folders_are_same;
use crate::domains::file_transfer::application::TransferFileSystemPort;
use crate::domains::file_transfer::domain::{EntryInfo, FileTransferError};
use crate::domains::shared_kernel::location::Location;

const LINKS_STAY_IN_ONE_SERVER_MESSAGE: &str =
    "Symbolic links can only be copied inside one server";

/// Sends each call to the adapter of its location: local paths to the disk, remote ones to the server.
/// Operations between the two kinds of location are copies, so only same-kind pairs reach an adapter.
pub struct RoutingTransferFileSystem {
    local: Arc<dyn TransferFileSystemPort>,
    remote: Arc<dyn TransferFileSystemPort>,
}

impl RoutingTransferFileSystem {
    pub fn new(
        local: Arc<dyn TransferFileSystemPort>,
        remote: Arc<dyn TransferFileSystemPort>,
    ) -> Self {
        Self { local, remote }
    }

    fn adapter_for(&self, location: &Location) -> &dyn TransferFileSystemPort {
        match location {
            Location::Local(_) => self.local.as_ref(),
            Location::Remote { .. } => self.remote.as_ref(),
        }
    }
}

impl TransferFileSystemPort for RoutingTransferFileSystem {
    fn entry_info(&self, location: &Location) -> Result<EntryInfo, FileTransferError> {
        self.adapter_for(location).entry_info(location)
    }

    fn exists(&self, location: &Location) -> Result<bool, FileTransferError> {
        self.adapter_for(location).exists(location)
    }

    fn read_children(&self, directory: &Location) -> Result<Vec<Location>, FileTransferError> {
        self.adapter_for(directory).read_children(directory)
    }

    fn canonicalize(&self, location: &Location) -> Result<Location, FileTransferError> {
        self.adapter_for(location).canonicalize(location)
    }

    fn create_directory(&self, location: &Location) -> Result<(), FileTransferError> {
        self.adapter_for(location).create_directory(location)
    }

    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileTransferError> {
        match (from, to) {
            (Location::Local(_), Location::Local(_)) => self.local.rename(from, to),
            (Location::Remote { .. }, Location::Remote { .. }) => self.remote.rename(from, to),
            _ => Err(FileTransferError::CrossesDevices),
        }
    }

    fn remove_entry(&self, location: &Location) -> Result<(), FileTransferError> {
        self.adapter_for(location).remove_entry(location)
    }

    fn remove_empty_directory(&self, location: &Location) -> Result<(), FileTransferError> {
        self.adapter_for(location).remove_empty_directory(location)
    }

    fn copy_symlink(&self, source: &Location, target: &Location) -> Result<(), FileTransferError> {
        match (source, target) {
            (Location::Local(_), Location::Local(_)) => self.local.copy_symlink(source, target),
            (Location::Remote { .. }, Location::Remote { .. }) => {
                self.remote.copy_symlink(source, target)
            }
            _ => Err(FileTransferError::Refused(
                LINKS_STAY_IN_ONE_SERVER_MESSAGE.to_owned(),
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
            (Location::Local(_), Location::Local(_)) => {
                self.local.copy_file(source, target, on_chunk)
            }
            _ => self.remote.copy_file(source, target, on_chunk),
        }
    }

    fn is_same_folder(
        &self,
        source: &Location,
        target: &Location,
    ) -> Result<bool, FileTransferError> {
        folders_are_same(
            self.adapter_for(source),
            source,
            self.adapter_for(target),
            target,
        )
    }
}
