use tauri::{AppHandle, Manager, Runtime};

pub const MAIN_WINDOW_LABEL: &str = "main";

pub fn focus_main_window<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        log::warn!("The main window is not available to show the open request");
        return;
    };
    if let Err(error) = window.unminimize() {
        log::warn!("The main window could not be restored: {error}");
    }
    if let Err(error) = window.show() {
        log::warn!("The main window could not be shown: {error}");
    }
    if let Err(error) = window.set_focus() {
        log::warn!("The main window could not take focus: {error}");
    }
}
