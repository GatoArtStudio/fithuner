use crate::domains::trash_bin::domain::{TrashBinError, TrashOutcome};

pub trait RestoreTrashedEntriesUseCase: Send + Sync {
    fn execute(&self, ids: &[String]) -> Result<TrashOutcome, TrashBinError>;
}
