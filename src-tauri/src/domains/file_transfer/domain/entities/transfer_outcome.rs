use crate::domains::file_transfer::domain::{FileTransferError, TransferredEntry};
use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct TransferOutcome {
    pub transferred_files: u64,
    pub skipped: Vec<Location>,
    pub failed: Vec<(Location, FileTransferError)>,
    pub cancelled: bool,
    /// Entries newly created by the transfer; merges and replacements are left out because they cannot be undone.
    pub transferred: Vec<TransferredEntry>,
}
