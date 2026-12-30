import { describe, expect, it, vi } from "vitest";
import { MAX_PINNED_FOLDERS } from "../navigation";
import { createSettingsStore } from "../settings";
import {
  movePinnedFolderInSettings,
  pinFolderInSettings,
  unpinFolderInSettings,
  type PinnedFoldersStores,
} from "./pinned-folders-actions";

function createStores(pinnedFolders: string[] = []) {
  const settingsStore = createSettingsStore({
    gateway: {
      loadSettings: vi.fn(),
      saveSettings: vi.fn().mockImplementation(async (settings) => settings),
    },
    notifyError: vi.fn(),
  });
  void settingsStore.getState().update({ sidebar: { pinnedFolders } });
  const notify = vi.fn();
  const stores: PinnedFoldersStores = { settingsStore, notify };
  return { stores, pinnedFolders: () => settingsStore.getState().settings.sidebar.pinnedFolders, notify };
}

describe("pinned folder actions", () => {
  it("pins a folder at the end of the list", () => {
    const { stores, pinnedFolders } = createStores(["/a"]);

    pinFolderInSettings(stores, "/b");

    expect(pinnedFolders()).toEqual(["/a", "/b"]);
  });

  it("does nothing when the folder is already pinned", () => {
    const { stores, pinnedFolders, notify } = createStores(["/a"]);

    pinFolderInSettings(stores, "/a");

    expect(pinnedFolders()).toEqual(["/a"]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("tells the user when the limit is reached", () => {
    const full = Array.from({ length: MAX_PINNED_FOLDERS }, (_, index) => `/folder-${index}`);
    const { stores, pinnedFolders, notify } = createStores(full);

    pinFolderInSettings(stores, "/one-more");

    expect(pinnedFolders()).toEqual(full);
    expect(notify).toHaveBeenCalledWith("You can pin up to 50 folders");
  });

  it("unpins a folder", () => {
    const { stores, pinnedFolders } = createStores(["/a", "/b"]);

    unpinFolderInSettings(stores, "/a");

    expect(pinnedFolders()).toEqual(["/b"]);
  });

  it("moves a folder and ignores moves past the ends", () => {
    const { stores, pinnedFolders } = createStores(["/a", "/b"]);

    movePinnedFolderInSettings(stores, "/b", -1);
    movePinnedFolderInSettings(stores, "/b", -1);

    expect(pinnedFolders()).toEqual(["/b", "/a"]);
  });
});
