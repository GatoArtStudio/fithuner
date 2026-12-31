use crate::domains::file_transfer::domain::{EntryInfo, FileTransferError};
use crate::domains::shared_kernel::location::Location;

pub trait TransferFileSystemPort: Send + Sync {
    fn entry_info(&self, path: &Location) -> Result<EntryInfo, FileTransferError>;
    fn exists(&self, path: &Location) -> Result<bool, FileTransferError>;
    fn read_children(&self, directory: &Location) -> Result<Vec<Location>, FileTransferError>;
    fn canonicalize(&self, path: &Location) -> Result<Location, FileTransferError>;
    fn create_directory(&self, path: &Location) -> Result<(), FileTransferError>;
    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileTransferError>;
    fn remove_entry(&self, path: &Location) -> Result<(), FileTransferError>;
    /// Removes a folder only when it has nothing in it. A folder with an entry left is an error, and nothing is removed.
    fn remove_empty_directory(&self, path: &Location) -> Result<(), FileTransferError>;
    fn copy_symlink(&self, source: &Location, target: &Location) -> Result<(), FileTransferError>;
    /// True when both locations are the same folder. Answers through the systems that hold them, so two
    /// connections to one server are recognized.
    fn is_same_folder(
        &self,
        source: &Location,
        target: &Location,
    ) -> Result<bool, FileTransferError>;

    /// Copies a file atomically. `on_chunk` receives the bytes just written and returns
    /// `false` to abort, which must leave no partial file behind.
    fn copy_file(
        &self,
        source: &Location,
        target: &Location,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), FileTransferError>;
}
