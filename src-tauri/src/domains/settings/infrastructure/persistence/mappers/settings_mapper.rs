use super::preview_mapper::{preview_to_domain, preview_to_model};
use super::sidebar_mapper::{sidebar_to_domain, sidebar_to_model};
use crate::domains::settings::domain::{
    AppSettings, AppearanceSettings, BrowsingSettings, ThemePreference, UpdateSettings,
};
use crate::domains::settings::infrastructure::persistence::models::{
    AppearanceModel, BrowsingModel, SettingsModel, ThemeModel, UpdatesModel,
};

pub const CURRENT_SCHEMA_VERSION: u32 = 1;

pub fn to_model(settings: &AppSettings) -> SettingsModel {
    SettingsModel {
        schema_version: CURRENT_SCHEMA_VERSION,
        appearance: AppearanceModel {
            theme: match settings.appearance.theme {
                ThemePreference::System => ThemeModel::System,
                ThemePreference::Light => ThemeModel::Light,
                ThemePreference::Dark => ThemeModel::Dark,
                ThemePreference::Black => ThemeModel::Black,
                ThemePreference::Nord => ThemeModel::Nord,
                ThemePreference::Dracula => ThemeModel::Dracula,
                ThemePreference::CatppuccinMocha => ThemeModel::CatppuccinMocha,
                ThemePreference::TokyoNight => ThemeModel::TokyoNight,
                ThemePreference::GruvboxDark => ThemeModel::GruvboxDark,
                ThemePreference::CatppuccinLatte => ThemeModel::CatppuccinLatte,
                ThemePreference::SolarizedLight => ThemeModel::SolarizedLight,
            },
        },
        browsing: BrowsingModel {
            show_hidden_files: settings.browsing.show_hidden_files,
            confirm_before_trash: settings.browsing.confirm_before_trash,
            restore_tabs_on_startup: settings.browsing.restore_tabs_on_startup,
            watch_folders: settings.browsing.watch_folders,
        },
        preview: preview_to_model(&settings.preview),
        sidebar: sidebar_to_model(&settings.sidebar),
        updates: UpdatesModel {
            check_on_startup: settings.updates.check_on_startup,
            auto_download: settings.updates.auto_download,
        },
    }
}

pub fn to_domain(model: SettingsModel) -> AppSettings {
    AppSettings {
        appearance: AppearanceSettings {
            theme: match model.appearance.theme {
                ThemeModel::System => ThemePreference::System,
                ThemeModel::Light => ThemePreference::Light,
                ThemeModel::Dark => ThemePreference::Dark,
                ThemeModel::Black => ThemePreference::Black,
                ThemeModel::Nord => ThemePreference::Nord,
                ThemeModel::Dracula => ThemePreference::Dracula,
                ThemeModel::CatppuccinMocha => ThemePreference::CatppuccinMocha,
                ThemeModel::TokyoNight => ThemePreference::TokyoNight,
                ThemeModel::GruvboxDark => ThemePreference::GruvboxDark,
                ThemeModel::CatppuccinLatte => ThemePreference::CatppuccinLatte,
                ThemeModel::SolarizedLight => ThemePreference::SolarizedLight,
            },
        },
        browsing: BrowsingSettings {
            show_hidden_files: model.browsing.show_hidden_files,
            confirm_before_trash: model.browsing.confirm_before_trash,
            restore_tabs_on_startup: model.browsing.restore_tabs_on_startup,
            watch_folders: model.browsing.watch_folders,
        },
        preview: preview_to_domain(model.preview),
        sidebar: sidebar_to_domain(model.sidebar),
        updates: UpdateSettings {
            check_on_startup: model.updates.check_on_startup,
            auto_download: model.updates.auto_download,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::settings::domain::{PreviewSettings, SidebarSettings};
    use crate::domains::shared_kernel::location::Location;

    const EVERY_THEME: [ThemePreference; 11] = [
        ThemePreference::System,
        ThemePreference::Light,
        ThemePreference::Dark,
        ThemePreference::Black,
        ThemePreference::Nord,
        ThemePreference::Dracula,
        ThemePreference::CatppuccinMocha,
        ThemePreference::TokyoNight,
        ThemePreference::GruvboxDark,
        ThemePreference::CatppuccinLatte,
        ThemePreference::SolarizedLight,
    ];

    #[test]
    fn round_trips_every_setting() {
        let settings = AppSettings {
            appearance: AppearanceSettings {
                theme: ThemePreference::Dark,
            },
            browsing: BrowsingSettings {
                show_hidden_files: true,
                confirm_before_trash: true,
                restore_tabs_on_startup: false,
                watch_folders: false,
            },
            preview: PreviewSettings {
                quick_look_enabled: false,
                ..PreviewSettings::default()
            },
            sidebar: SidebarSettings::new([Location::from(std::env::temp_dir().join("projects"))]),
            updates: UpdateSettings {
                check_on_startup: false,
                auto_download: true,
            },
        };

        assert_eq!(to_domain(to_model(&settings)), settings);
    }

    #[test]
    fn keeps_every_theme_through_the_model() {
        for theme in EVERY_THEME {
            let settings = AppSettings {
                appearance: AppearanceSettings { theme },
                ..AppSettings::default()
            };

            assert_eq!(to_domain(to_model(&settings)).appearance.theme, theme);
        }
    }

    #[test]
    fn keeps_the_order_of_saved_pinned_folders() {
        let folders = vec![
            Location::from(std::env::temp_dir().join("zeta")),
            Location::from(std::env::temp_dir().join("alpha")),
        ];
        let settings = AppSettings {
            sidebar: SidebarSettings::new(folders.clone()),
            ..AppSettings::default()
        };

        let restored = to_domain(to_model(&settings));

        assert_eq!(restored.sidebar.pinned_folders(), folders);
    }

    #[test]
    fn loads_an_empty_sidebar_when_the_section_is_missing() {
        let model: SettingsModel = serde_json::from_str(r#"{ "schemaVersion": 1 }"#).unwrap();

        assert!(to_domain(model).sidebar.pinned_folders().is_empty());
    }

    #[test]
    fn an_empty_model_maps_to_the_default_settings() {
        assert_eq!(to_domain(SettingsModel::default()), AppSettings::default());
    }

    #[test]
    fn stamps_the_current_schema_version() {
        assert_eq!(
            to_model(&AppSettings::default()).schema_version,
            CURRENT_SCHEMA_VERSION
        );
    }
}
