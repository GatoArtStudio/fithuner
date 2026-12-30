use std::sync::Arc;

use tauri::State;

use crate::domains::folder_watching::application::UpdateWatchedFoldersUseCase;
use crate::interface::tauri::locations::all_local_paths;

pub const FOLDER_CHANGED_EVENT: &str = "folder-changed";

#[tauri::command]
pub fn watch_folders(
    use_case: State<'_, Arc<dyn UpdateWatchedFoldersUseCase>>,
    paths: Vec<String>,
) -> Result<(), String> {
    let folders = all_local_paths(&paths).map_err(|error| error.to_string())?;
    use_case.execute(folders).map_err(|error| error.to_string())
}
