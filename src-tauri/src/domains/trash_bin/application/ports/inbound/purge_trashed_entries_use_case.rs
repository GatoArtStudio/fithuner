use crate::domains::trash_bin::domain::{TrashBinError, TrashOutcome};

pub trait PurgeTrashedEntriesUseCase: Send + Sync {
    fn execute(&self, ids: &[String]) -> Result<TrashOutcome, TrashBinError>;
}
