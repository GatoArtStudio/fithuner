use std::sync::Arc;

use crate::domains::trash_bin::application::ports::{
    OpenSystemTrashUseCase, SystemTrashOpenerPort,
};
use crate::domains::trash_bin::domain::TrashBinError;

pub struct OpenSystemTrash {
    opener: Arc<dyn SystemTrashOpenerPort>,
}

impl OpenSystemTrash {
    pub fn new(opener: Arc<dyn SystemTrashOpenerPort>) -> Self {
        Self { opener }
    }
}

impl OpenSystemTrashUseCase for OpenSystemTrash {
    fn execute(&self) -> Result<(), TrashBinError> {
        self.opener.open_trash_folder()
    }
}
