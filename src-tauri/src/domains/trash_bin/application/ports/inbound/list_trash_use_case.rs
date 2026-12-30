use crate::domains::trash_bin::domain::{TrashBinError, TrashedEntry};

pub trait ListTrashUseCase: Send + Sync {
    fn execute(&self) -> Result<Vec<TrashedEntry>, TrashBinError>;
}
