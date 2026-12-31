use std::sync::Arc;

use tauri::State;

use super::dtos::{FilePreviewErrorDto, FolderSummaryDto, TextPreviewDto};
use crate::domains::file_preview::application::{
    ReadImagePreviewUseCase, ReadTextPreviewUseCase, SummarizeFolderUseCase,
};
use crate::domains::file_preview::domain::FilePreviewError;
use crate::domains::shared_kernel::location::Location;

/// Reads run on the blocking pool, so a slow server never freezes the window.
#[tauri::command]
pub async fn read_text_preview(
    use_case: State<'_, Arc<dyn ReadTextPreviewUseCase>>,
    path: String,
    max_bytes: u64,
) -> Result<Option<TextPreviewDto>, FilePreviewErrorDto> {
    let use_case = use_case.inner().clone();
    let path = Location::parse(&path).map_err(FilePreviewError::from)?;
    run_blocking(move || {
        use_case
            .execute(&path, max_bytes)
            .map(|preview| preview.map(Into::into))
    })
    .await
}

/// The raw bytes of an image on a server, sent without JSON encoding.
#[tauri::command]
pub async fn read_image_preview(
    use_case: State<'_, Arc<dyn ReadImagePreviewUseCase>>,
    path: String,
) -> Result<tauri::ipc::Response, FilePreviewErrorDto> {
    let use_case = use_case.inner().clone();
    let path = Location::parse(&path).map_err(FilePreviewError::from)?;
    run_blocking(move || use_case.execute(&path).map(tauri::ipc::Response::new)).await
}

#[tauri::command(async)]
pub fn summarize_folder(
    use_case: State<'_, Arc<dyn SummarizeFolderUseCase>>,
    path: String,
) -> Result<FolderSummaryDto, FilePreviewErrorDto> {
    let path = Location::parse(&path).map_err(FilePreviewError::from)?;
    use_case.execute(&path).map(Into::into).map_err(Into::into)
}

async fn run_blocking<T, Work>(work: Work) -> Result<T, FilePreviewErrorDto>
where
    T: Send + 'static,
    Work: FnOnce() -> Result<T, FilePreviewError> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(result) => result.map_err(Into::into),
        Err(error) => Err(FilePreviewError::Unexpected(error.to_string()).into()),
    }
}
