use tauri::{AppHandle, Emitter, Runtime};

use crate::domains::open_requests::application::OpenRequestsNotifierPort;

pub const OPEN_REQUESTS_CHANGED_EVENT: &str = "open-requests-changed";

pub struct TauriOpenRequestsNotifier<R: Runtime> {
    app: AppHandle<R>,
}

impl<R: Runtime> TauriOpenRequestsNotifier<R> {
    pub fn new(app: AppHandle<R>) -> Self {
        Self { app }
    }
}

impl<R: Runtime> OpenRequestsNotifierPort for TauriOpenRequestsNotifier<R> {
    fn requests_changed(&self) {
        if let Err(error) = self.app.emit(OPEN_REQUESTS_CHANGED_EVENT, ()) {
            log::warn!("The window could not be told about open requests: {error}");
        }
    }
}
