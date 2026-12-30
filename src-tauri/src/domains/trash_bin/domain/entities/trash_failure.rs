use crate::domains::trash_bin::domain::TrashBinError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashFailure {
    pub id: String,
    pub name: String,
    pub error: TrashBinError,
}
