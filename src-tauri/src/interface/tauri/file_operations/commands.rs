use std::sync::Arc;

use tauri::State;

use super::dtos::{BatchOutcomeDto, EntryMoveDto, FileOperationErrorDto, NewEntryKindDto};
use crate::domains::file_operations::application::{
    CreateEntryUseCase, DeleteEntriesPermanentlyUseCase, MoveEntriesUseCase, OpenEntryUseCase,
    RenameEntryUseCase, RestoreEntriesUseCase, TrashEntriesUseCase,
};
use crate::domains::file_operations::domain::{EntryMove, FileOperationError};
use crate::domains::shared_kernel::location::Location;
use crate::interface::tauri::locations::{parse_local_path, parse_local_paths, parse_locations};

#[tauri::command]
pub fn open_entry(
    use_case: State<'_, Arc<dyn OpenEntryUseCase>>,
    path: String,
) -> Result<(), FileOperationErrorDto> {
    let path = parse_local_path(&path).map_err(FileOperationError::from)?;
    use_case.execute(&path).map_err(Into::into)
}

#[tauri::command]
pub fn create_entry(
    use_case: State<'_, Arc<dyn CreateEntryUseCase>>,
    parent_path: String,
    kind: NewEntryKindDto,
) -> Result<String, FileOperationErrorDto> {
    let parent = Location::parse(&parent_path).map_err(FileOperationError::from)?;
    use_case
        .execute(&parent, kind.into())
        .map(|location| location.to_string())
        .map_err(Into::into)
}

#[tauri::command]
pub fn rename_entry(
    use_case: State<'_, Arc<dyn RenameEntryUseCase>>,
    path: String,
    new_name: String,
) -> Result<String, FileOperationErrorDto> {
    let path = Location::parse(&path).map_err(FileOperationError::from)?;
    use_case
        .execute(&path, &new_name)
        .map(|location| location.to_string())
        .map_err(Into::into)
}

#[tauri::command]
pub fn trash_entries(
    use_case: State<'_, Arc<dyn TrashEntriesUseCase>>,
    paths: Vec<String>,
) -> BatchOutcomeDto {
    let (valid_paths, rejected) = parse_local_paths(paths);
    BatchOutcomeDto::from(use_case.execute(valid_paths)).with_rejected(rejected)
}

#[tauri::command]
pub fn delete_entries_permanently(
    use_case: State<'_, Arc<dyn DeleteEntriesPermanentlyUseCase>>,
    paths: Vec<String>,
) -> BatchOutcomeDto {
    let (valid_locations, rejected) = parse_locations(paths);
    BatchOutcomeDto::from(use_case.execute(valid_locations)).with_rejected(rejected)
}

#[tauri::command]
pub fn move_entries(
    use_case: State<'_, Arc<dyn MoveEntriesUseCase>>,
    moves: Vec<EntryMoveDto>,
) -> BatchOutcomeDto {
    let mut valid_moves: Vec<EntryMove> = Vec::new();
    let mut rejected = Vec::new();
    for dto in moves {
        match dto.into_entry_move() {
            Ok(entry_move) => valid_moves.push(entry_move),
            Err(item) => rejected.push(item),
        }
    }
    BatchOutcomeDto::from(use_case.execute(valid_moves)).with_rejected(rejected)
}

#[tauri::command]
pub fn restore_entries(
    use_case: State<'_, Arc<dyn RestoreEntriesUseCase>>,
    paths: Vec<String>,
) -> BatchOutcomeDto {
    let (valid_paths, rejected) = parse_local_paths(paths);
    BatchOutcomeDto::from(use_case.execute(valid_paths)).with_rejected(rejected)
}
