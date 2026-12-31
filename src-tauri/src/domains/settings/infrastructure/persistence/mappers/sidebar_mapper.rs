use crate::domains::settings::domain::SidebarSettings;
use crate::domains::settings::infrastructure::persistence::models::SidebarModel;
use crate::domains::shared_kernel::location::Location;

pub fn sidebar_to_model(settings: &SidebarSettings) -> SidebarModel {
    SidebarModel {
        pinned_folders: settings
            .pinned_folders()
            .iter()
            .map(ToString::to_string)
            .collect(),
    }
}

/// A saved entry that is neither an absolute local path nor a valid remote folder is dropped.
pub fn sidebar_to_domain(model: SidebarModel) -> SidebarSettings {
    SidebarSettings::new(
        model
            .pinned_folders
            .iter()
            .filter_map(|text| Location::parse(text).ok()),
    )
}
