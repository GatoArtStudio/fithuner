use crate::domains::trash_bin::application::SystemTrashOpenerPort;
use crate::domains::trash_bin::domain::TrashBinError;

pub struct SystemTrashOpener;

impl SystemTrashOpenerPort for SystemTrashOpener {
    #[cfg(target_os = "macos")]
    fn open_trash_folder(&self) -> Result<(), TrashBinError> {
        const MACOS_TRASH_FOLDER: &str = ".Trash";

        let home = dirs::home_dir().ok_or_else(|| {
            TrashBinError::Unexpected("the home folder could not be found".into())
        })?;
        opener::open(home.join(MACOS_TRASH_FOLDER))
            .map_err(|error| TrashBinError::Unexpected(error.to_string()))
    }

    #[cfg(not(target_os = "macos"))]
    fn open_trash_folder(&self) -> Result<(), TrashBinError> {
        Err(TrashBinError::Unavailable)
    }
}
