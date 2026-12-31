export const THEME_PREFERENCES = [
  "system",
  "light",
  "dark",
  "black",
  "nord",
  "dracula",
  "catppuccinMocha",
  "tokyoNight",
  "gruvboxDark",
  "catppuccinLatte",
  "solarizedLight",
] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export interface AppearanceSettings {
  theme: ThemePreference;
}

export interface BrowsingSettings {
  showHiddenFiles: boolean;
  confirmBeforeTrash: boolean;
  restoreTabsOnStartup: boolean;
  watchFolders: boolean;
}

export type PanelPosition = "right" | "bottom";

export interface SizedProviderSettings {
  enabled: boolean;
  maxSizeMegabytes: number;
}

export interface ToggleProviderSettings {
  enabled: boolean;
}

export interface PreviewProvidersSettings {
  image: SizedProviderSettings;
  text: SizedProviderSettings;
  markdown: SizedProviderSettings;
  json: SizedProviderSettings;
  csv: SizedProviderSettings;
  pdf: SizedProviderSettings;
  audio: ToggleProviderSettings;
  video: ToggleProviderSettings;
  folder: ToggleProviderSettings;
}

export interface PreviewSettings {
  panelEnabled: boolean;
  showPanel: boolean;
  panelPosition: PanelPosition;
  panelSizePx: number;
  quickLookEnabled: boolean;
  providers: PreviewProvidersSettings;
}

export interface UpdateSettings {
  checkOnStartup: boolean;
  autoDownload: boolean;
}

export interface SidebarSettings {
  pinnedFolders: string[];
}

export interface AppSettings {
  appearance: AppearanceSettings;
  browsing: BrowsingSettings;
  preview: PreviewSettings;
  sidebar: SidebarSettings;
  updates: UpdateSettings;
}

export type PreviewProvidersPatch = {
  [Provider in keyof PreviewProvidersSettings]?: Partial<PreviewProvidersSettings[Provider]>;
};

export interface PreviewPatch extends Partial<Omit<PreviewSettings, "providers">> {
  providers?: PreviewProvidersPatch;
}

export interface SettingsPatch {
  appearance?: Partial<AppearanceSettings>;
  browsing?: Partial<BrowsingSettings>;
  preview?: PreviewPatch;
  sidebar?: Partial<SidebarSettings>;
  updates?: Partial<UpdateSettings>;
}

export type SettingsSection = "general" | "appearance" | "preview" | "updates";

export const DEFAULT_SETTINGS: AppSettings = {
  appearance: { theme: "system" },
  browsing: {
    showHiddenFiles: false,
    confirmBeforeTrash: false,
    restoreTabsOnStartup: true,
    watchFolders: true,
  },
  preview: {
    panelEnabled: true,
    showPanel: true,
    panelPosition: "right",
    panelSizePx: 340,
    quickLookEnabled: true,
    providers: {
      image: { enabled: true, maxSizeMegabytes: 25 },
      text: { enabled: true, maxSizeMegabytes: 1 },
      markdown: { enabled: true, maxSizeMegabytes: 1 },
      json: { enabled: true, maxSizeMegabytes: 2 },
      csv: { enabled: true, maxSizeMegabytes: 5 },
      pdf: { enabled: true, maxSizeMegabytes: 100 },
      audio: { enabled: true },
      video: { enabled: true },
      folder: { enabled: true },
    },
  },
  sidebar: { pinnedFolders: [] },
  updates: { checkOnStartup: true, autoDownload: false },
};
