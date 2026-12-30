use serde::{Deserialize, Serialize};

use super::preview_settings_dto::PreviewSettingsDto;
use super::sidebar_settings_dto::SidebarSettingsDto;
use crate::domains::settings::domain::{
    AppSettings, AppearanceSettings, BrowsingSettings, ThemePreference, UpdateSettings,
};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemePreferenceDto {
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettingsDto {
    theme: ThemePreferenceDto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowsingSettingsDto {
    show_hidden_files: bool,
    confirm_before_trash: bool,
    restore_tabs_on_startup: bool,
    watch_folders: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettingsDto {
    check_on_startup: bool,
    auto_download: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsDto {
    appearance: AppearanceSettingsDto,
    browsing: BrowsingSettingsDto,
    preview: PreviewSettingsDto,
    #[serde(default)]
    sidebar: SidebarSettingsDto,
    updates: UpdateSettingsDto,
}

impl From<AppSettings> for SettingsDto {
    fn from(settings: AppSettings) -> Self {
        Self {
            appearance: AppearanceSettingsDto {
                theme: match settings.appearance.theme {
                    ThemePreference::System => ThemePreferenceDto::System,
                    ThemePreference::Light => ThemePreferenceDto::Light,
                    ThemePreference::Dark => ThemePreferenceDto::Dark,
                },
            },
            browsing: BrowsingSettingsDto {
                show_hidden_files: settings.browsing.show_hidden_files,
                confirm_before_trash: settings.browsing.confirm_before_trash,
                restore_tabs_on_startup: settings.browsing.restore_tabs_on_startup,
                watch_folders: settings.browsing.watch_folders,
            },
            preview: settings.preview.into(),
            sidebar: settings.sidebar.into(),
            updates: UpdateSettingsDto {
                check_on_startup: settings.updates.check_on_startup,
                auto_download: settings.updates.auto_download,
            },
        }
    }
}

impl From<SettingsDto> for AppSettings {
    fn from(dto: SettingsDto) -> Self {
        Self {
            appearance: AppearanceSettings {
                theme: match dto.appearance.theme {
                    ThemePreferenceDto::System => ThemePreference::System,
                    ThemePreferenceDto::Light => ThemePreference::Light,
                    ThemePreferenceDto::Dark => ThemePreference::Dark,
                },
            },
            browsing: BrowsingSettings {
                show_hidden_files: dto.browsing.show_hidden_files,
                confirm_before_trash: dto.browsing.confirm_before_trash,
                restore_tabs_on_startup: dto.browsing.restore_tabs_on_startup,
                watch_folders: dto.browsing.watch_folders,
            },
            preview: dto.preview.into(),
            sidebar: dto.sidebar.into(),
            updates: UpdateSettings {
                check_on_startup: dto.updates.check_on_startup,
                auto_download: dto.updates.auto_download,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_a_settings_payload_without_the_sidebar_section() {
        let mut payload = serde_json::to_value(SettingsDto::from(AppSettings::default())).unwrap();
        payload.as_object_mut().unwrap().remove("sidebar");

        let dto: SettingsDto = serde_json::from_value(payload).unwrap();

        assert!(AppSettings::from(dto).sidebar.pinned_folders().is_empty());
    }
}
