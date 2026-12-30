use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::domains::remote_connections::application::KeyFilePickerPort;
use crate::domains::remote_connections::domain::ConnectionError;

const KEY_PICKER_TITLE: &str = "Choose a private key";
const MAIN_WINDOW_LABEL: &str = "main";
const SSH_FOLDER_NAME: &str = ".ssh";
const PATH_NOT_SUPPORTED_MESSAGE: &str = "The chosen file cannot be read as a local path";

/// Opens the native file dialog that the connection form uses to pick a private key. The path only
/// travels: the key file itself is never read here.
pub struct TauriKeyFilePicker {
    app: AppHandle,
}

impl TauriKeyFilePicker {
    pub fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

impl KeyFilePickerPort for TauriKeyFilePicker {
    fn choose_key_file(&self) -> Result<Option<PathBuf>, ConnectionError> {
        let mut dialog = self.app.dialog().file().set_title(KEY_PICKER_TITLE);
        if let Some(folder) = key_dialog_folder(dirs::home_dir(), |path| path.is_dir()) {
            dialog = dialog.set_directory(folder);
        }
        if let Some(window) = self.app.get_webview_window(MAIN_WINDOW_LABEL) {
            dialog = dialog.set_parent(&window);
        }
        let Some(file) = dialog.blocking_pick_file() else {
            return Ok(None);
        };
        file.into_path()
            .map(Some)
            .map_err(|_| ConnectionError::Unexpected(PATH_NOT_SUPPORTED_MESSAGE.to_owned()))
    }

    fn is_file(&self, path: &Path) -> bool {
        path.is_file()
    }
}

/// The folder the dialog opens in: the SSH folder of the user when it exists, else the home folder.
pub(crate) fn key_dialog_folder(
    home: Option<PathBuf>,
    is_folder: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    let home = home?;
    let ssh_folder = home.join(SSH_FOLDER_NAME);
    if is_folder(&ssh_folder) {
        Some(ssh_folder)
    } else {
        Some(home)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_in_the_ssh_folder_when_it_exists() {
        let folder = key_dialog_folder(Some(PathBuf::from("/home/ana")), |path| {
            path == Path::new("/home/ana/.ssh")
        });

        assert_eq!(folder, Some(PathBuf::from("/home/ana/.ssh")));
    }

    #[test]
    fn opens_in_the_home_folder_when_there_is_no_ssh_folder() {
        let folder = key_dialog_folder(Some(PathBuf::from("/home/ana")), |_| false);

        assert_eq!(folder, Some(PathBuf::from("/home/ana")));
    }

    #[test]
    fn opens_without_a_folder_when_the_home_folder_is_unknown() {
        assert_eq!(key_dialog_folder(None, |_| true), None);
    }
}
