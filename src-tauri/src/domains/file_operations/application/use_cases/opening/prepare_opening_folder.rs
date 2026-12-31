use std::path::PathBuf;
use std::sync::Arc;

use crate::domains::file_operations::application::ports::{
    OpeningFolderPort, PrepareOpeningFolderUseCase,
};
use crate::domains::file_operations::domain::FileOperationError;

pub struct PrepareOpeningFolder {
    folders: Arc<dyn OpeningFolderPort>,
}

impl PrepareOpeningFolder {
    pub fn new(folders: Arc<dyn OpeningFolderPort>) -> Self {
        Self { folders }
    }
}

impl PrepareOpeningFolderUseCase for PrepareOpeningFolder {
    fn execute(&self) -> Result<PathBuf, FileOperationError> {
        self.folders.create_private_folder()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::file_operations::application::use_cases::opening::fake_opening_folders::FakeOpeningFolders;

    #[test]
    fn creates_a_new_folder_for_each_call() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let use_case = PrepareOpeningFolder::new(folders.clone());

        let first = use_case.execute().unwrap();
        let second = use_case.execute().unwrap();

        assert_ne!(first, second);
        assert_eq!(folders.created_folders(), vec![first, second]);
    }

    #[test]
    fn a_failure_to_create_the_folder_is_reported() {
        let folders = Arc::new(FakeOpeningFolders::failing_to_create());

        assert!(PrepareOpeningFolder::new(folders).execute().is_err());
    }
}
