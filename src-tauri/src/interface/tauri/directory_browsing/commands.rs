use std::sync::Arc;

use tauri::State;

use super::dtos::{CommandErrorDto, DirectoryListingDto};
use crate::domains::directory_browsing::application::ListDirectoryUseCase;
use crate::domains::directory_browsing::domain::FileSystemError;
use crate::domains::shared_kernel::location::Location;

/// Runs on the blocking pool: a slow server must not hold a tokio worker or delay local browsing.
#[tauri::command]
pub async fn list_directory(
    use_case: State<'_, Arc<dyn ListDirectoryUseCase>>,
    path: Option<String>,
) -> Result<DirectoryListingDto, CommandErrorDto> {
    let requested = path
        .as_deref()
        .map(Location::parse)
        .transpose()
        .map_err(FileSystemError::from)?;
    let use_case = use_case.inner().clone();
    tauri::async_runtime::spawn_blocking(move || use_case.execute(requested))
        .await
        .map_err(|error| FileSystemError::Unexpected(error.to_string()))?
        .map(Into::into)
        .map_err(Into::into)
}
