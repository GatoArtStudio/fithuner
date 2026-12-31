use crate::domains::shared_kernel::location::Location;

/// A top-level entry that was created at `to` from `from` and can therefore be undone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransferredEntry {
    pub from: Location,
    pub to: Location,
}
