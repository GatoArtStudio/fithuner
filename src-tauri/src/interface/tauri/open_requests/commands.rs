use std::sync::Arc;

use tauri::State;

use super::dtos::OpenRequestDto;
use crate::domains::open_requests::application::TakeOpenRequestsUseCase;

#[tauri::command]
pub fn take_open_requests(
    use_case: State<'_, Arc<dyn TakeOpenRequestsUseCase>>,
) -> Vec<OpenRequestDto> {
    use_case.execute().into_iter().map(Into::into).collect()
}
