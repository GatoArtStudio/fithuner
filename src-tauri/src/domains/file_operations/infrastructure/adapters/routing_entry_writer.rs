use std::sync::Arc;

use crate::domains::file_operations::application::EntryWriterPort;
use crate::domains::file_operations::domain::FileOperationError;
use crate::domains::shared_kernel::location::Location;

const DIFFERENT_KINDS_MESSAGE: &str =
    "An item cannot be moved between this computer and a server here; copy it instead";

/// Sends each call to the writer of its location: local paths to the disk, remote ones to the server.
pub struct RoutingEntryWriter {
    local: Arc<dyn EntryWriterPort>,
    remote: Arc<dyn EntryWriterPort>,
}

impl RoutingEntryWriter {
    pub fn new(local: Arc<dyn EntryWriterPort>, remote: Arc<dyn EntryWriterPort>) -> Self {
        Self { local, remote }
    }

    fn writer_for(&self, location: &Location) -> &dyn EntryWriterPort {
        match location {
            Location::Local(_) => self.local.as_ref(),
            Location::Remote { .. } => self.remote.as_ref(),
        }
    }
}

impl EntryWriterPort for RoutingEntryWriter {
    fn entry_exists(&self, location: &Location) -> Result<bool, FileOperationError> {
        self.writer_for(location).entry_exists(location)
    }

    fn list_entry_names(&self, directory: &Location) -> Result<Vec<String>, FileOperationError> {
        self.writer_for(directory).list_entry_names(directory)
    }

    fn create_file(&self, location: &Location) -> Result<(), FileOperationError> {
        self.writer_for(location).create_file(location)
    }

    fn create_directory(&self, location: &Location) -> Result<(), FileOperationError> {
        self.writer_for(location).create_directory(location)
    }

    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileOperationError> {
        match (from, to) {
            (Location::Local(_), Location::Local(_)) => self.local.rename(from, to),
            (Location::Remote { .. }, Location::Remote { .. }) => self.remote.rename(from, to),
            _ => Err(FileOperationError::Unexpected(
                DIFFERENT_KINDS_MESSAGE.to_owned(),
            )),
        }
    }

    fn delete_permanently(&self, location: &Location) -> Result<(), FileOperationError> {
        self.writer_for(location).delete_permanently(location)
    }
}
