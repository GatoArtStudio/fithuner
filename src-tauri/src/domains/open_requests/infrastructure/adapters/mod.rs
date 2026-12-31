#[cfg(target_os = "linux")]
mod desktop;
mod file_system;
mod tauri_events;

#[cfg(target_os = "linux")]
pub use desktop::GioDefaultFileManager;
pub use file_system::StdPathInspector;
pub use tauri_events::TauriOpenRequestsNotifier;
