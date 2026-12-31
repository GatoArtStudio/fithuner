mod adapters;

#[cfg(target_os = "linux")]
pub use adapters::GioDefaultFileManager;
pub use adapters::{StdPathInspector, TauriOpenRequestsNotifier};
