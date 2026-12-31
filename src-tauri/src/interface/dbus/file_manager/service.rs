use std::sync::Arc;

use tauri::AppHandle;

use crate::domains::open_requests::application::{OpenRequestInput, QueueOpenRequestsUseCase};
use crate::domains::open_requests::domain::OpenIntent;
use crate::interface::tauri::open_requests::single_instance::current_working_directory;
use crate::interface::tauri::open_requests::window::focus_main_window;

pub const FILE_MANAGER_NAME: &str = "org.freedesktop.FileManager1";
pub const FILE_MANAGER_PATH: &str = "/org/freedesktop/FileManager1";

/// Serves `org.freedesktop.FileManager1`, the interface file managers and browsers call for
/// "Show in folder".
pub struct FileManagerService {
    app: AppHandle,
    queue: Arc<dyn QueueOpenRequestsUseCase>,
}

impl FileManagerService {
    pub fn new(app: AppHandle, queue: Arc<dyn QueueOpenRequestsUseCase>) -> Self {
        Self { app, queue }
    }

    fn receive(&self, uris: Vec<String>, intent: OpenIntent) {
        let input = OpenRequestInput {
            texts: uris,
            base_directory: current_working_directory(),
            intent,
        };
        let queue = self.queue.clone();
        let app = self.app.clone();
        drop(tauri::async_runtime::spawn_blocking(move || {
            queue.execute(input);
            focus_main_window(&app);
        }));
    }
}

#[zbus::interface(name = "org.freedesktop.FileManager1")]
impl FileManagerService {
    async fn show_folders(&self, uris: Vec<String>, _startup_id: String) {
        self.receive(uris, OpenIntent::Open);
    }

    async fn show_items(&self, uris: Vec<String>, _startup_id: String) {
        self.receive(uris, OpenIntent::Reveal);
    }

    /// There is no properties dialog yet, so the items are shown in their folder.
    async fn show_item_properties(&self, uris: Vec<String>, _startup_id: String) {
        self.receive(uris, OpenIntent::Reveal);
    }
}
