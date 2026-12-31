use drag::{CursorPosition, DragItem, DragMode, DragResult, Image, Options};
use tauri::WebviewWindow;

use super::DRAG_ICON;
use crate::domains::native_drag::application::{
    NativeDragFinishedCallback, NativeDragKeysCallback,
};
use crate::domains::native_drag::domain::{NativeDragMode, NativeDragOutcome, NativeDragRequest};

fn outcome_of(result: DragResult) -> NativeDragOutcome {
    match result {
        DragResult::Dropped => NativeDragOutcome::Dropped,
        DragResult::Cancel => NativeDragOutcome::Cancelled,
    }
}

fn mode_of(mode: NativeDragMode) -> DragMode {
    match mode {
        NativeDragMode::Copy => DragMode::Copy,
        NativeDragMode::Move => DragMode::Move,
    }
}

pub fn begin_drag(
    window: &WebviewWindow,
    request: NativeDragRequest,
    on_finished: NativeDragFinishedCallback,
    _on_keys_changed: NativeDragKeysCallback,
) -> Result<(), String> {
    drag::start_drag(
        window,
        DragItem::Files(request.paths),
        Image::Raw(DRAG_ICON.to_vec()),
        move |result: DragResult, _position: CursorPosition| on_finished(outcome_of(result)),
        Options {
            mode: mode_of(request.mode),
            ..Options::default()
        },
    )
    .map_err(|error| error.to_string())
}
