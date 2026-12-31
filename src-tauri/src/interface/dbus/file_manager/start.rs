use std::sync::Arc;

use tauri::AppHandle;
use zbus::Connection;
use zbus::fdo::{RequestNameFlags, RequestNameReply};

use super::service::{FILE_MANAGER_NAME, FILE_MANAGER_PATH, FileManagerService};
use crate::domains::open_requests::application::{
    DefaultFileManagerPort, QueueOpenRequestsUseCase,
};

/// Requests the file manager name only when Fithuner is the default folder application. The name
/// is queued, never taken from its owner: when that owner quits, Fithuner receives it.
/// Failing here only costs the "Show in folder" integration, so it is logged and never shown.
pub async fn start_file_manager_service(
    app: AppHandle,
    queue: Arc<dyn QueueOpenRequestsUseCase>,
    default_file_manager: Arc<dyn DefaultFileManagerPort>,
) {
    let is_default = tauri::async_runtime::spawn_blocking(move || {
        default_file_manager.is_default_file_manager()
    })
    .await;
    match is_default {
        Ok(true) => {}
        Ok(false) => {
            log::info!(
                "Fithuner is not the default folder application, so it does not take folder requests"
            );
            return;
        }
        Err(error) => {
            log::warn!("The default folder application could not be checked: {error}");
            return;
        }
    }

    let Some(connection) = build_connection(app, queue).await else {
        return;
    };
    request_name(&connection).await;
    // The connection serves requests only while it is alive, so it stays until the app exits.
    std::future::pending::<()>().await;
}

async fn build_connection(
    app: AppHandle,
    queue: Arc<dyn QueueOpenRequestsUseCase>,
) -> Option<Connection> {
    let built: zbus::Result<Connection> = async {
        zbus::connection::Builder::session()?
            .serve_at(FILE_MANAGER_PATH, FileManagerService::new(app, queue))?
            .build()
            .await
    }
    .await;
    match built {
        Ok(connection) => Some(connection),
        Err(error) => {
            log::warn!("Folder requests from other applications are unavailable: {error}");
            None
        }
    }
}

/// The default flags of zbus replace the owner and refuse to wait, so the only flag here is explicit.
async fn request_name(connection: &Connection) {
    match connection
        .request_name_with_flags(FILE_MANAGER_NAME, RequestNameFlags::AllowReplacement.into())
        .await
    {
        Ok(RequestNameReply::PrimaryOwner) => {
            log::info!("Fithuner receives folder requests from other applications");
        }
        Ok(RequestNameReply::InQueue) => {
            log::info!(
                "Fithuner waits for the folder request service name held by another application"
            );
        }
        Ok(reply) => {
            log::info!("Another application keeps the folder request service name: {reply:?}");
        }
        Err(error) => {
            log::warn!("The folder request service name could not be requested: {error}");
        }
    }
}
