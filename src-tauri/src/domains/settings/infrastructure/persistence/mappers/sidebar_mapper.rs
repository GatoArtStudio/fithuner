use std::path::PathBuf;

use crate::domains::settings::domain::SidebarSettings;
use crate::domains::settings::infrastructure::persistence::models::SidebarModel;

pub fn sidebar_to_model(settings: &SidebarSettings) -> SidebarModel {
    SidebarModel {
        pinned_folders: settings
            .pinned_folders()
            .iter()
            .map(|folder| folder.to_string_lossy().into_owned())
            .collect(),
    }
}

pub fn sidebar_to_domain(model: SidebarModel) -> SidebarSettings {
    SidebarSettings::new(model.pinned_folders.into_iter().map(PathBuf::from))
}
