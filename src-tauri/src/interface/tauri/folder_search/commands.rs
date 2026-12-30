use std::sync::Arc;
use std::thread;
use std::time::Instant;

use tauri::{AppHandle, Emitter, State};

use super::dtos::{SearchFinishedDto, SearchMatchDto, SearchMatchesDto, SearchRequestDto};
use super::match_batcher::MatchBatcher;
use super::sessions::SearchSessions;
use crate::domains::folder_search::application::SearchFolderUseCase;
use crate::interface::tauri::locations::parse_local_path;

pub const MATCHES_EVENT: &str = "search-matches";
pub const FINISHED_EVENT: &str = "search-finished";

#[tauri::command]
pub fn start_search(
    app: AppHandle,
    use_case: State<'_, Arc<dyn SearchFolderUseCase>>,
    sessions: State<'_, Arc<SearchSessions>>,
    request: SearchRequestDto,
) -> Result<String, String> {
    parse_local_path(&request.root).map_err(|error| error.to_string())?;
    let (search_id, cancellation) = sessions.register();
    let use_case = use_case.inner().clone();
    let sessions = sessions.inner().clone();
    let returned_id = search_id.clone();

    thread::spawn(move || {
        let started_at = Instant::now();
        let mut batcher = MatchBatcher::new();
        let emit_matches = |matches: Vec<SearchMatchDto>| {
            let _ = app.emit(
                MATCHES_EVENT,
                SearchMatchesDto {
                    search_id: search_id.clone(),
                    matches,
                },
            );
        };

        let result = use_case.execute(
            request.into(),
            &mut |found| {
                if let Some(batch) = batcher.push(SearchMatchDto::from(found), Instant::now()) {
                    emit_matches(batch);
                }
            },
            &cancellation,
        );

        let leftovers = batcher.take();
        if !leftovers.is_empty() {
            emit_matches(leftovers);
        }
        sessions.remove(&search_id);
        match &result {
            Ok(summary) => log::info!(
                "Search {search_id} finished in {:?}: {} matches, {} entries scanned, truncated {}, cancelled {}",
                started_at.elapsed(),
                summary.total_matches,
                summary.scanned_entries,
                summary.is_truncated,
                summary.was_cancelled
            ),
            Err(error) => log::warn!("Search {search_id} failed: {error}"),
        }
        let _ = app.emit(
            FINISHED_EVENT,
            SearchFinishedDto::from_result(&search_id, result),
        );
    });

    Ok(returned_id)
}

#[tauri::command]
pub fn cancel_search(sessions: State<'_, Arc<SearchSessions>>, search_id: String) {
    sessions.cancel(&search_id);
}
