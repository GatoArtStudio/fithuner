use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use super::dtos::{
    NativeDragErrorDto, NativeDragFinishedDto, NativeDragKeysDto, NativeDragModeDto,
};
use crate::domains::native_drag::application::StartNativeDragUseCase;
use crate::domains::native_drag::domain::{NativeDragError, NativeDragRequest};
use crate::interface::tauri::locations::all_local_paths;

pub const NATIVE_DRAG_FINISHED_EVENT: &str = "native-drag-finished";
pub const NATIVE_DRAG_KEYS_EVENT: &str = "native-drag-keys";

#[tauri::command]
pub async fn start_native_drag(
    app: AppHandle,
    use_case: State<'_, Arc<dyn StartNativeDragUseCase>>,
    paths: Vec<String>,
    mode: NativeDragModeDto,
) -> Result<(), NativeDragErrorDto> {
    let paths =
        all_local_paths(&paths).map_err(|error| NativeDragError::Unavailable(error.to_string()))?;
    let use_case = use_case.inner().clone();
    let request = NativeDragRequest {
        paths,
        mode: mode.into(),
    };

    let keys_app = app.clone();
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
            Box::new(move |keys| {
                let _ = keys_app.emit(NATIVE_DRAG_KEYS_EVENT, NativeDragKeysDto::from(keys));
            }),
        )
    })
    .await
    .map_err(|error| NativeDragError::Unavailable(error.to_string()))?
    .map_err(Into::into)
}
