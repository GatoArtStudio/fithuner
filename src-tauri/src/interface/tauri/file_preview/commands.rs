use std::sync::Arc;

use tauri::State;

use super::dtos::{FilePreviewErrorDto, FolderSummaryDto, TextPreviewDto};
use crate::domains::file_preview::application::{ReadTextPreviewUseCase, SummarizeFolderUseCase};
use crate::domains::file_preview::domain::FilePreviewError;
use crate::domains::shared_kernel::location::Location;

#[tauri::command(async)]
pub fn read_text_preview(
    use_case: State<'_, Arc<dyn ReadTextPreviewUseCase>>,
    path: String,
    max_bytes: u64,
) -> Result<Option<TextPreviewDto>, FilePreviewErrorDto> {
    let path = Location::parse(&path).map_err(FilePreviewError::from)?;
    use_case
        .execute(&path, max_bytes)
        .map(|preview| preview.map(Into::into))
        .map_err(Into::into)
}

#[tauri::command(async)]
pub fn summarize_folder(
    use_case: State<'_, Arc<dyn SummarizeFolderUseCase>>,
    path: String,
) -> Result<FolderSummaryDto, FilePreviewErrorDto> {
    let path = Location::parse(&path).map_err(FilePreviewError::from)?;
    use_case.execute(&path).map(Into::into).map_err(Into::into)
}
