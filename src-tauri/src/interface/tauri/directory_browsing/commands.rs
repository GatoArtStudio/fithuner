use std::sync::Arc;

use tauri::State;

use super::dtos::{CommandErrorDto, DirectoryListingDto};
use crate::domains::directory_browsing::application::ListDirectoryUseCase;
use crate::domains::directory_browsing::domain::FileSystemError;
use crate::domains::shared_kernel::location::Location;

#[tauri::command(async)]
pub fn list_directory(
    use_case: State<'_, Arc<dyn ListDirectoryUseCase>>,
    path: Option<String>,
) -> Result<DirectoryListingDto, CommandErrorDto> {
    let requested = path
        .as_deref()
        .map(Location::parse)
        .transpose()
        .map_err(FileSystemError::from)?;
    use_case
        .execute(requested)
        .map(Into::into)
        .map_err(Into::into)
}
