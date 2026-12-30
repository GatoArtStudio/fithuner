use crate::domains::file_transfer::domain::TransferMode;
use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransferRequest {
    pub sources: Vec<Location>,
    pub destination_directory: Location,
    pub mode: TransferMode,
}
