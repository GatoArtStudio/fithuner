use std::sync::Arc;

use tauri::State;

use super::dtos::{TrashBinErrorDto, TrashOutcomeDto, TrashedEntryDto};
use crate::domains::trash_bin::application::{
    IsTrashViewAvailableUseCase, ListTrashUseCase, OpenSystemTrashUseCase,
    PurgeTrashedEntriesUseCase, RestoreTrashedEntriesUseCase,
};
use crate::domains::trash_bin::domain::TrashBinError;

#[tauri::command]
pub fn is_trash_view_available(use_case: State<'_, Arc<dyn IsTrashViewAvailableUseCase>>) -> bool {
    use_case.execute()
}

#[tauri::command]
pub async fn list_trash(
    use_case: State<'_, Arc<dyn ListTrashUseCase>>,
) -> Result<Vec<TrashedEntryDto>, TrashBinErrorDto> {
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute())
        .await
        .map(|entries| entries.into_iter().map(Into::into).collect())
}

#[tauri::command]
pub async fn restore_trashed_entries(
    use_case: State<'_, Arc<dyn RestoreTrashedEntriesUseCase>>,
    ids: Vec<String>,
) -> Result<TrashOutcomeDto, TrashBinErrorDto> {
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute(&ids))
        .await
        .map(Into::into)
}

#[tauri::command]
pub async fn purge_trashed_entries(
    use_case: State<'_, Arc<dyn PurgeTrashedEntriesUseCase>>,
    ids: Vec<String>,
) -> Result<TrashOutcomeDto, TrashBinErrorDto> {
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute(&ids))
        .await
        .map(Into::into)
}

#[tauri::command]
pub async fn open_system_trash(
    use_case: State<'_, Arc<dyn OpenSystemTrashUseCase>>,
) -> Result<(), TrashBinErrorDto> {
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute()).await
}

async fn run_blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, TrashBinError> + Send + 'static,
) -> Result<T, TrashBinErrorDto> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| TrashBinError::Unexpected(error.to_string()))?
        .map_err(Into::into)
}
