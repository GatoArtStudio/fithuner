use crate::domains::trash_bin::domain::TrashFailure;

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct TrashOutcome {
    pub succeeded: Vec<String>,
    pub failed: Vec<TrashFailure>,
}
