use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use super::dtos::{NativeDragErrorDto, NativeDragFinishedDto, NativeDragModeDto};
use crate::domains::native_drag::application::StartNativeDragUseCase;
use crate::domains::native_drag::domain::{NativeDragError, NativeDragRequest};

pub const NATIVE_DRAG_FINISHED_EVENT: &str = "native-drag-finished";

#[tauri::command]
pub async fn start_native_drag(
    app: AppHandle,
    use_case: State<'_, Arc<dyn StartNativeDragUseCase>>,
    paths: Vec<String>,
    mode: NativeDragModeDto,
) -> Result<(), NativeDragErrorDto> {
    let use_case = use_case.inner().clone();
    let request = NativeDragRequest {
        paths: paths.into_iter().map(PathBuf::from).collect(),
        mode: mode.into(),
    };

    // The use case waits for the main thread, so it must not run on it.
    tauri::async_runtime::spawn_blocking(move || {
        use_case.execute(
            request,
            Box::new(move |outcome| {
                let _ = app.emit(
                    NATIVE_DRAG_FINISHED_EVENT,
                    NativeDragFinishedDto::from(outcome),
                );
            }),
        )
    })
    .await
    .map_err(|error| NativeDragError::Unavailable(error.to_string()))?
    .map_err(Into::into)
}
