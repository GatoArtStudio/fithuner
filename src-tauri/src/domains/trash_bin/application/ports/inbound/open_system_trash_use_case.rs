use crate::domains::trash_bin::domain::TrashBinError;

pub trait OpenSystemTrashUseCase: Send + Sync {
    fn execute(&self) -> Result<(), TrashBinError>;
}
