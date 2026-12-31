use crate::domains::file_transfer::domain::EntryInfo;
use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransferConflict {
    pub source: Location,
    pub target: Location,
    pub source_info: EntryInfo,
    pub target_info: EntryInfo,
}
