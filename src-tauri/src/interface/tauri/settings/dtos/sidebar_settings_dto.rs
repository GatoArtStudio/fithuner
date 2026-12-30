use serde::{Deserialize, Serialize};

use crate::domains::settings::domain::SidebarSettings;
use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SidebarSettingsDto {
    pinned_folders: Vec<String>,
}

impl From<SidebarSettings> for SidebarSettingsDto {
    fn from(settings: SidebarSettings) -> Self {
        Self {
            pinned_folders: settings
                .pinned_folders()
                .iter()
                .map(ToString::to_string)
                .collect(),
        }
    }
}

impl From<SidebarSettingsDto> for SidebarSettings {
    fn from(dto: SidebarSettingsDto) -> Self {
        SidebarSettings::new(
            dto.pinned_folders
                .iter()
                .filter_map(|text| Location::parse(text).ok()),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_a_payload_without_the_sidebar_section() {
        let dto: SidebarSettingsDto = serde_json::from_str("{}").unwrap();

        assert!(SidebarSettings::from(dto).pinned_folders().is_empty());
    }

    #[test]
    fn drops_relative_folders_from_the_payload() {
        let absolute = std::env::temp_dir().join("kept");
        let payload = serde_json::json!({
            "pinnedFolders": ["relative", absolute.to_string_lossy()]
        });
        let dto: SidebarSettingsDto = serde_json::from_value(payload).unwrap();

        let settings = SidebarSettings::from(dto);

        assert_eq!(settings.pinned_folders(), [Location::from(absolute)]);
    }

    #[test]
    fn keeps_remote_folders_from_the_payload() {
        let payload = serde_json::json!({ "pinnedFolders": ["remote://nas/var/www"] });
        let dto: SidebarSettingsDto = serde_json::from_value(payload).unwrap();

        let settings = SidebarSettings::from(dto);

        assert_eq!(
            settings.pinned_folders(),
            [Location::parse("remote://nas/var/www").unwrap()]
        );
    }

    #[test]
    fn serializes_pinned_folders_in_camel_case() {
        let json =
            serde_json::to_value(SidebarSettingsDto::from(SidebarSettings::default())).unwrap();

        assert_eq!(json["pinnedFolders"], serde_json::json!([]));
    }
}
