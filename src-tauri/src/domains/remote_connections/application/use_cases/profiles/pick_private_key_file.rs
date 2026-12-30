use std::sync::Arc;

use crate::domains::remote_connections::application::{
    KeyFilePickerPort, PickPrivateKeyFileUseCase,
};
use crate::domains::remote_connections::domain::{ConnectionError, private_key_path_for};

pub struct PickPrivateKeyFile {
    picker: Arc<dyn KeyFilePickerPort>,
}

impl PickPrivateKeyFile {
    pub fn new(picker: Arc<dyn KeyFilePickerPort>) -> Self {
        Self { picker }
    }
}

impl PickPrivateKeyFileUseCase for PickPrivateKeyFile {
    fn execute(&self) -> Result<Option<String>, ConnectionError> {
        let Some(picked) = self.picker.choose_key_file()? else {
            return Ok(None);
        };
        private_key_path_for(&picked, |path| self.picker.is_file(path)).map(Some)
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::*;

    struct FakePicker {
        choice: Result<Option<PathBuf>, ConnectionError>,
        files: Vec<PathBuf>,
    }

    impl KeyFilePickerPort for FakePicker {
        fn choose_key_file(&self) -> Result<Option<PathBuf>, ConnectionError> {
            self.choice.clone()
        }

        fn is_file(&self, path: &Path) -> bool {
            self.files.iter().any(|file| file == path)
        }
    }

    fn picker(choice: Option<&str>, files: &[&str]) -> Arc<FakePicker> {
        Arc::new(FakePicker {
            choice: Ok(choice.map(PathBuf::from)),
            files: files.iter().map(PathBuf::from).collect(),
        })
    }

    #[test]
    fn returns_the_chosen_private_key() {
        let use_case = PickPrivateKeyFile::new(picker(Some("/home/ana/.ssh/id_ed25519"), &[]));

        assert_eq!(
            use_case.execute(),
            Ok(Some("/home/ana/.ssh/id_ed25519".to_owned()))
        );
    }

    #[test]
    fn returns_the_private_key_of_a_chosen_public_key() {
        let use_case = PickPrivateKeyFile::new(picker(
            Some("/home/ana/.ssh/id_ed25519.pub"),
            &["/home/ana/.ssh/id_ed25519"],
        ));

        assert_eq!(
            use_case.execute(),
            Ok(Some("/home/ana/.ssh/id_ed25519".to_owned()))
        );
    }

    #[test]
    fn returns_nothing_when_the_user_cancels() {
        let use_case = PickPrivateKeyFile::new(picker(None, &[]));

        assert_eq!(use_case.execute(), Ok(None));
    }

    #[test]
    fn reports_a_failing_dialog() {
        let failing = Arc::new(FakePicker {
            choice: Err(ConnectionError::Unexpected(
                "The dialog is not available".to_owned(),
            )),
            files: Vec::new(),
        });

        assert!(matches!(
            PickPrivateKeyFile::new(failing).execute(),
            Err(ConnectionError::Unexpected(_))
        ));
    }
}
