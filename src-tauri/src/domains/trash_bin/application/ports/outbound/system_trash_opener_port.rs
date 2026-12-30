use crate::domains::trash_bin::domain::TrashBinError;

pub trait SystemTrashOpenerPort: Send + Sync {
    fn open_trash_folder(&self) -> Result<(), TrashBinError>;
}
