use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime, plugin::TauriPlugin};

use super::window::focus_main_window;
use crate::domains::open_requests::application::{OpenRequestInput, QueueOpenRequestsUseCase};
use crate::domains::open_requests::domain::{OpenIntent, arguments_to_texts};

const DEBUG_SINGLE_INSTANCE_VARIABLE: &str = "FITHUNER_SINGLE_INSTANCE";

/// Debug builds run beside the installed app, so they skip the single instance and the D-Bus
/// service unless asked for.
pub fn single_instance_enabled() -> bool {
    !cfg!(debug_assertions)
        || std::env::var(DEBUG_SINGLE_INSTANCE_VARIABLE).is_ok_and(|value| value == "1")
}

pub fn single_instance_plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_single_instance::init(|app: &AppHandle<R>, arguments, working_directory| {
        focus_main_window(app);
        match app.try_state::<Arc<dyn QueueOpenRequestsUseCase>>() {
            Some(queue) => queue_arguments(
                queue.inner().clone(),
                arguments,
                PathBuf::from(working_directory),
            ),
            None => log::warn!("An open request arrived before the app was ready and was not kept"),
        }
    })
}

pub fn current_working_directory() -> PathBuf {
    std::env::current_dir().unwrap_or_else(|error| {
        log::warn!(
            "The working directory is unknown, so relative paths use the process directory: {error}"
        );
        PathBuf::new()
    })
}

/// Reads the disk, so it runs on a blocking thread. The first argument is the program itself.
pub fn queue_arguments(
    queue: Arc<dyn QueueOpenRequestsUseCase>,
    arguments: Vec<String>,
    base_directory: PathBuf,
) {
    let input = OpenRequestInput {
        texts: arguments_to_texts(arguments),
        base_directory,
        intent: OpenIntent::Open,
    };
    drop(tauri::async_runtime::spawn_blocking(move || {
        queue.execute(input)
    }));
}
