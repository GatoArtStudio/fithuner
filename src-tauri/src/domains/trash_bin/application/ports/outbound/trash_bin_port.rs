use crate::domains::trash_bin::domain::{TrashBinError, TrashedEntry};

/// Entries passed to `restore` and `purge` were returned by `list`. Implementations must
/// resolve each one against the trash as it is now and never act on an id they did not list.
/// Results are returned in the same order as the entries.
pub trait TrashBinPort: Send + Sync {
    fn is_available(&self) -> bool;

    fn list(&self) -> Result<Vec<TrashedEntry>, TrashBinError>;

    fn restore(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>>;

    fn purge(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>>;
}
