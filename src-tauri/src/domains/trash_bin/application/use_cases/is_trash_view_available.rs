use std::sync::Arc;

use crate::domains::trash_bin::application::ports::{IsTrashViewAvailableUseCase, TrashBinPort};

pub struct IsTrashViewAvailable {
    trash_bin: Arc<dyn TrashBinPort>,
}

impl IsTrashViewAvailable {
    pub fn new(trash_bin: Arc<dyn TrashBinPort>) -> Self {
        Self { trash_bin }
    }
}

impl IsTrashViewAvailableUseCase for IsTrashViewAvailable {
    fn execute(&self) -> bool {
        self.trash_bin.is_available()
    }
}
