use std::sync::Arc;

use tauri::State;

use super::dtos::{BatchOutcomeDto, EntryMoveDto, FileOperationErrorDto, NewEntryKindDto};
use crate::domains::file_operations::application::{
    CreateEntryUseCase, DeleteEntriesPermanentlyUseCase, MoveEntriesUseCase,
    OpenDownloadedCopyUseCase, OpenEntryUseCase, PrepareOpeningFolderUseCase, RenameEntryUseCase,
    RestoreEntriesUseCase, TrashEntriesUseCase,
};
use crate::domains::file_operations::domain::{EntryMove, FileOperationError};
use crate::domains::shared_kernel::location::Location;
use crate::interface::tauri::locations::{parse_local_path, parse_local_paths, parse_locations};

/// Every command that touches the disk runs on the blocking pool, so a slow folder never freezes the window.
#[tauri::command]
pub async fn open_entry(
    use_case: State<'_, Arc<dyn OpenEntryUseCase>>,
    path: String,
) -> Result<(), FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let path = parse_local_path(&path).map_err(FileOperationError::from)?;
    run_blocking(move || use_case.execute(&path)).await
}

/// Makes a private folder for a copy that will be opened, and returns its path.
#[tauri::command]
pub async fn prepare_opening_folder(
    use_case: State<'_, Arc<dyn PrepareOpeningFolderUseCase>>,
) -> Result<String, FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    run_blocking(move || {
        use_case
            .execute()
            .map(|folder| folder.to_string_lossy().into_owned())
    })
    .await
}

/// Opens a copy that was downloaded from a server into a folder made by `prepare_opening_folder`.
#[tauri::command]
pub async fn open_downloaded_copy(
    use_case: State<'_, Arc<dyn OpenDownloadedCopyUseCase>>,
    path: String,
) -> Result<(), FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let path = parse_local_path(&path).map_err(FileOperationError::from)?;
    run_blocking(move || use_case.execute(&path)).await
}

#[tauri::command]
pub async fn create_entry(
    use_case: State<'_, Arc<dyn CreateEntryUseCase>>,
    parent_path: String,
    kind: NewEntryKindDto,
) -> Result<String, FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let parent = Location::parse(&parent_path).map_err(FileOperationError::from)?;
    run_blocking(move || {
        use_case
            .execute(&parent, kind.into())
            .map(|location| location.to_string())
    })
    .await
}

#[tauri::command]
pub async fn rename_entry(
    use_case: State<'_, Arc<dyn RenameEntryUseCase>>,
    path: String,
    new_name: String,
) -> Result<String, FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let path = Location::parse(&path).map_err(FileOperationError::from)?;
    run_blocking(move || {
        use_case
            .execute(&path, &new_name)
            .map(|location| location.to_string())
    })
    .await
}

#[tauri::command]
pub async fn trash_entries(
    use_case: State<'_, Arc<dyn TrashEntriesUseCase>>,
    paths: Vec<String>,
) -> Result<BatchOutcomeDto, FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let (valid_paths, rejected) = parse_local_paths(paths);
    run_batch(move || BatchOutcomeDto::from(use_case.execute(valid_paths)).with_rejected(rejected))
        .await
}

#[tauri::command]
pub async fn delete_entries_permanently(
    use_case: State<'_, Arc<dyn DeleteEntriesPermanentlyUseCase>>,
    paths: Vec<String>,
) -> Result<BatchOutcomeDto, FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let (valid_locations, rejected) = parse_locations(paths);
    run_batch(move || {
        BatchOutcomeDto::from(use_case.execute(valid_locations)).with_rejected(rejected)
    })
    .await
}

#[tauri::command]
pub async fn move_entries(
    use_case: State<'_, Arc<dyn MoveEntriesUseCase>>,
    moves: Vec<EntryMoveDto>,
) -> Result<BatchOutcomeDto, FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let mut valid_moves: Vec<EntryMove> = Vec::new();
    let mut rejected = Vec::new();
    for dto in moves {
        match dto.into_entry_move() {
            Ok(entry_move) => valid_moves.push(entry_move),
            Err(item) => rejected.push(item),
        }
    }
    run_batch(move || BatchOutcomeDto::from(use_case.execute(valid_moves)).with_rejected(rejected))
        .await
}

#[tauri::command]
pub async fn restore_entries(
    use_case: State<'_, Arc<dyn RestoreEntriesUseCase>>,
    paths: Vec<String>,
) -> Result<BatchOutcomeDto, FileOperationErrorDto> {
    let use_case = use_case.inner().clone();
    let (valid_paths, rejected) = parse_local_paths(paths);
    run_batch(move || BatchOutcomeDto::from(use_case.execute(valid_paths)).with_rejected(rejected))
        .await
}

async fn run_blocking<T, Work>(work: Work) -> Result<T, FileOperationErrorDto>
where
    T: Send + 'static,
    Work: FnOnce() -> Result<T, FileOperationError> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(result) => result.map_err(Into::into),
        Err(error) => Err(FileOperationError::Unexpected(error.to_string()).into()),
    }
}

/// A batch that cannot run on the blocking pool is an error, never a silent success.
async fn run_batch<Work>(work: Work) -> Result<BatchOutcomeDto, FileOperationErrorDto>
where
    Work: FnOnce() -> BatchOutcomeDto + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| FileOperationError::Unexpected(error.to_string()).into())
}
