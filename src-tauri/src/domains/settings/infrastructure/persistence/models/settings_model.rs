use serde::{Deserialize, Serialize};

use super::{PreviewModel, SidebarModel, UpdatesModel};

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SettingsModel {
    pub schema_version: u32,
    pub appearance: AppearanceModel,
    pub browsing: BrowsingModel,
    pub preview: PreviewModel,
    pub sidebar: SidebarModel,
    pub updates: UpdatesModel,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearanceModel {
    pub theme: ThemeModel,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BrowsingModel {
    pub show_hidden_files: bool,
    pub confirm_before_trash: bool,
    pub restore_tabs_on_startup: bool,
    pub watch_folders: bool,
}

impl Default for BrowsingModel {
    fn default() -> Self {
        Self {
            show_hidden_files: false,
            confirm_before_trash: false,
            restore_tabs_on_startup: true,
            watch_folders: true,
        }
    }
}

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ThemeModel {
    Light,
    Dark,
    Black,
    Nord,
    Dracula,
    CatppuccinMocha,
    TokyoNight,
    GruvboxDark,
    CatppuccinLatte,
    SolarizedLight,
    #[default]
    #[serde(other)]
    System,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_every_theme_with_its_id() {
        let names = [
            (ThemeModel::System, "system"),
            (ThemeModel::Light, "light"),
            (ThemeModel::Dark, "dark"),
            (ThemeModel::Black, "black"),
            (ThemeModel::Nord, "nord"),
            (ThemeModel::Dracula, "dracula"),
            (ThemeModel::CatppuccinMocha, "catppuccinMocha"),
            (ThemeModel::TokyoNight, "tokyoNight"),
            (ThemeModel::GruvboxDark, "gruvboxDark"),
            (ThemeModel::CatppuccinLatte, "catppuccinLatte"),
            (ThemeModel::SolarizedLight, "solarizedLight"),
        ];

        for (theme, id) in names {
            assert_eq!(serde_json::to_value(theme).unwrap(), id);
            let read: ThemeModel = serde_json::from_value(serde_json::json!(id)).unwrap();
            assert_eq!(serde_json::to_value(read).unwrap(), id);
        }
    }

    #[test]
    fn reads_unknown_theme_names_as_system() {
        let theme: ThemeModel = serde_json::from_str(r#""sepia""#).unwrap();

        assert!(matches!(theme, ThemeModel::System));
    }
}
