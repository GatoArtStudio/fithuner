use gtk::gio::{self, prelude::AppInfoExt};

use crate::domains::open_requests::application::DefaultFileManagerPort;

const FOLDER_CONTENT_TYPE: &str = "inode/directory";
const DESKTOP_ID_MARKER: &str = "fithuner";

pub struct GioDefaultFileManager;

impl DefaultFileManagerPort for GioDefaultFileManager {
    fn is_default_file_manager(&self) -> bool {
        gio::AppInfo::default_for_type(FOLDER_CONTENT_TYPE, false)
            .and_then(|application| application.id())
            .is_some_and(|desktop_id| desktop_id.to_ascii_lowercase().contains(DESKTOP_ID_MARKER))
    }
}
