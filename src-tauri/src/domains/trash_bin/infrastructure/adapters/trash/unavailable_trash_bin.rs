use crate::domains::trash_bin::application::TrashBinPort;
use crate::domains::trash_bin::domain::{TrashBinError, TrashedEntry};

/// Used on systems without a trash listing (macOS): the trash view is hidden and every call
/// reports the feature as unavailable.
pub struct TrashCrateBin;

impl TrashBinPort for TrashCrateBin {
    fn is_available(&self) -> bool {
        false
    }

    fn list(&self) -> Result<Vec<TrashedEntry>, TrashBinError> {
        Err(TrashBinError::Unavailable)
    }

    fn restore(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
        unavailable_for_each(entries)
    }

    fn purge(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
        unavailable_for_each(entries)
    }
}

fn unavailable_for_each(entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
    entries
        .iter()
        .map(|_| Err(TrashBinError::Unavailable))
        .collect()
}
