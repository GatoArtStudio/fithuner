import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../entities/app-settings";
import { mergeSettings } from "./merge-settings";

describe("mergeSettings", () => {
  it("changes only the patched fields", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { browsing: { showHiddenFiles: true } });

    expect(merged.browsing).toEqual({ ...DEFAULT_SETTINGS.browsing, showHiddenFiles: true });
    expect(merged.appearance).toEqual(DEFAULT_SETTINGS.appearance);
  });

  it("does not mutate the original settings", () => {
    mergeSettings(DEFAULT_SETTINGS, { appearance: { theme: "dark" } });

    expect(DEFAULT_SETTINGS.appearance.theme).toBe("system");
  });

  it("merges a single provider without touching the others", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { preview: { providers: { csv: { maxSizeMegabytes: 12 } } } });

    expect(merged.preview.providers.csv).toEqual({ enabled: true, maxSizeMegabytes: 12 });
    expect(merged.preview.providers.pdf).toEqual(DEFAULT_SETTINGS.preview.providers.pdf);
  });

  it("merges panel options while keeping the providers", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { preview: { panelPosition: "bottom", showPanel: false } });

    expect(merged.preview).toMatchObject({ panelPosition: "bottom", showPanel: false, panelSizePx: 340 });
    expect(merged.preview.providers).toEqual(DEFAULT_SETTINGS.preview.providers);
  });

  it("merges update preferences without touching the rest", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { updates: { autoDownload: true } });

    expect(merged.updates).toEqual({ checkOnStartup: true, autoDownload: true });
    expect(merged.preview).toEqual(DEFAULT_SETTINGS.preview);
  });

  it("replaces the pinned folders as a whole", () => {
    const withFolders = mergeSettings(DEFAULT_SETTINGS, { sidebar: { pinnedFolders: ["/a", "/b"] } });
    const reordered = mergeSettings(withFolders, { sidebar: { pinnedFolders: ["/b"] } });

    expect(reordered.sidebar.pinnedFolders).toEqual(["/b"]);
    expect(withFolders.sidebar.pinnedFolders).toEqual(["/a", "/b"]);
  });

  it("keeps the default sidebar settings when a patch has none", () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { browsing: { showHiddenFiles: true } });

    expect(merged.sidebar).toEqual({ pinnedFolders: [] });
  });

  it("keeps updates off by default except for the startup check", () => {
    expect(DEFAULT_SETTINGS.updates).toEqual({ checkOnStartup: true, autoDownload: false });
  });
});
