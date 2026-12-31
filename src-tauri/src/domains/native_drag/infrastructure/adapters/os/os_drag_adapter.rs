use std::sync::mpsc;

use tauri::{AppHandle, Manager};

use crate::domains::native_drag::application::{
    NativeDragFinishedCallback, NativeDragKeysCallback, NativeDragPort,
};
use crate::domains::native_drag::domain::{NativeDragError, NativeDragRequest};

#[cfg(not(target_os = "linux"))]
use super::drag_crate_drag::begin_drag;
#[cfg(target_os = "linux")]
use super::gtk_drag::begin_drag;

const MAIN_WINDOW_LABEL: &str = "main";

pub struct OsDragAdapter {
    app: AppHandle,
}

impl OsDragAdapter {
    pub fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

fn unavailable(reason: impl ToString) -> NativeDragError {
    NativeDragError::Unavailable(reason.to_string())
}

impl NativeDragPort for OsDragAdapter {
    fn start(
        &self,
        request: NativeDragRequest,
        on_finished: NativeDragFinishedCallback,
        on_keys_changed: NativeDragKeysCallback,
    ) -> Result<(), NativeDragError> {
        let (sender, receiver) = mpsc::channel();
        let app = self.app.clone();

        self.app
            .run_on_main_thread(move || {
                let result = app
                    .get_webview_window(MAIN_WINDOW_LABEL)
                    .ok_or_else(|| unavailable("the main window is not available"))
                    .and_then(|window| {
                        begin_drag(&window, request, on_finished, on_keys_changed)
                            .map_err(unavailable)
                    });
                let _ = sender.send(result);
            })
            .map_err(unavailable)?;

        receiver.recv().map_err(unavailable)?
    }
}
