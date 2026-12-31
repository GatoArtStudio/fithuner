use std::path::Path;
use std::sync::Arc;

use crate::domains::file_operations::application::ports::{
    FileOpenerPort, OpenDownloadedCopyUseCase, OpeningFolderPort,
};
use crate::domains::file_operations::domain::{FileOperationError, is_program_file};

const NOT_A_COPY_MESSAGE: &str = "Only a copy made for opening can be opened this way";
const PROGRAM_MESSAGE: &str =
    "Programs from a server are not opened. Copy the file to this computer first";

pub struct OpenDownloadedCopy {
    folders: Arc<dyn OpeningFolderPort>,
    opener: Arc<dyn FileOpenerPort>,
}

impl OpenDownloadedCopy {
    pub fn new(folders: Arc<dyn OpeningFolderPort>, opener: Arc<dyn FileOpenerPort>) -> Self {
        Self { folders, opener }
    }
}

impl OpenDownloadedCopyUseCase for OpenDownloadedCopy {
    fn execute(&self, path: &Path) -> Result<(), FileOperationError> {
        let inspection = self.folders.inspect_copy(path)?;
        if !inspection.is_regular_file || !inspection.is_directly_inside_opening_folder {
            return Err(FileOperationError::Unsupported(
                NOT_A_COPY_MESSAGE.to_owned(),
            ));
        }
        let file_name = inspection
            .canonical_path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        if is_program_file(&file_name, &inspection.header, cfg!(windows)) {
            return Err(FileOperationError::Unsupported(PROGRAM_MESSAGE.to_owned()));
        }
        self.folders
            .clear_execute_bits(&inspection.canonical_path)?;
        self.folders
            .mark_as_downloaded(&inspection.canonical_path)?;
        self.opener
            .open_with_default_application(&inspection.canonical_path)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::domains::file_operations::application::use_cases::fake_ports::InMemoryEntries;
    use crate::domains::file_operations::application::use_cases::opening::fake_opening_folders::FakeOpeningFolders;

    fn copy(name: &str) -> PathBuf {
        PathBuf::from("/opening")
            .join("3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5f")
            .join(name)
    }

    fn use_case(
        folders: &Arc<FakeOpeningFolders>,
        opener: &Arc<InMemoryEntries>,
    ) -> OpenDownloadedCopy {
        OpenDownloadedCopy::new(folders.clone(), opener.clone())
    }

    #[test]
    fn opens_a_text_copy_after_clearing_its_execute_bits() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let opener = Arc::new(InMemoryEntries::default());
        let path = copy("notes.txt");
        folders.add_copy(path.clone(), b"hello", true);

        use_case(&folders, &opener).execute(&path).unwrap();

        assert_eq!(opener.opened_paths(), vec![path.clone()]);
        assert_eq!(folders.cleared_paths(), vec![path]);
    }

    #[test]
    fn refuses_a_program_by_extension_and_opens_nothing() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let opener = Arc::new(InMemoryEntries::default());
        let path = copy("setup.EXE. ");
        folders.add_copy(path.clone(), b"MZ", true);

        let error = use_case(&folders, &opener).execute(&path).unwrap_err();

        assert_eq!(
            error,
            FileOperationError::Unsupported(PROGRAM_MESSAGE.to_owned())
        );
        assert!(opener.opened_paths().is_empty());
        assert!(folders.cleared_paths().is_empty());
    }

    #[test]
    fn refuses_a_file_without_extension_that_has_a_program_header() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let opener = Arc::new(InMemoryEntries::default());
        let path = copy("tool");
        folders.add_copy(path.clone(), b"\x7fELF", true);

        assert!(use_case(&folders, &opener).execute(&path).is_err());
        assert!(opener.opened_paths().is_empty());
    }

    #[test]
    fn refuses_a_link_or_a_folder_in_the_opening_folder() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let opener = Arc::new(InMemoryEntries::default());
        let path = copy("linked.txt");
        folders.add_copy_that_is_not_a_regular_file(path.clone());

        let error = use_case(&folders, &opener).execute(&path).unwrap_err();

        assert_eq!(
            error,
            FileOperationError::Unsupported(NOT_A_COPY_MESSAGE.to_owned())
        );
        assert!(opener.opened_paths().is_empty());
    }

    #[test]
    fn refuses_a_file_that_is_not_directly_inside_an_opening_folder() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let opener = Arc::new(InMemoryEntries::default());
        let path = copy("notes.txt");
        folders.add_copy_outside_opening_folders(path.clone(), b"hello");

        let error = use_case(&folders, &opener).execute(&path).unwrap_err();

        assert_eq!(
            error,
            FileOperationError::Unsupported(NOT_A_COPY_MESSAGE.to_owned())
        );
        assert!(opener.opened_paths().is_empty());
    }

    #[test]
    fn a_missing_file_is_reported_and_nothing_is_opened() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let opener = Arc::new(InMemoryEntries::default());

        let error = use_case(&folders, &opener)
            .execute(&copy("missing.txt"))
            .unwrap_err();

        assert_eq!(error, FileOperationError::NotFound);
        assert!(opener.opened_paths().is_empty());
    }

    #[test]
    fn a_copy_is_marked_as_downloaded_before_it_opens() {
        let folders = Arc::new(FakeOpeningFolders::default());
        let opener = Arc::new(InMemoryEntries::default());
        let path = copy("notes.txt");
        folders.add_copy(path.clone(), b"hello", true);

        use_case(&folders, &opener).execute(&path).unwrap();

        assert_eq!(folders.marked_paths(), vec![path.clone()]);
        assert_eq!(opener.opened_paths(), vec![path]);
    }

    #[test]
    fn a_copy_that_cannot_be_marked_is_not_opened() {
        let folders = Arc::new(FakeOpeningFolders::default().failing_to_mark());
        let opener = Arc::new(InMemoryEntries::default());
        let path = copy("notes.txt");
        folders.add_copy(path.clone(), b"hello", true);

        assert!(use_case(&folders, &opener).execute(&path).is_err());
        assert!(opener.opened_paths().is_empty());
    }
}
