import {
  MAX_PINNED_FOLDERS,
  isPinned,
  movePinnedFolder,
  pinFolder,
  unpinFolder,
  type PinnedFolderStep,
} from "../navigation";
import type { SettingsStore } from "../settings";

export interface PinnedFoldersStores {
  settingsStore: SettingsStore;
  notify: (message: string) => void;
}

function savePinnedFolders(stores: PinnedFoldersStores, pinnedFolders: string[], next: string[]) {
  if (next === pinnedFolders) return;
  void stores.settingsStore.getState().update({ sidebar: { pinnedFolders: next } });
}

export function pinFolderInSettings(stores: PinnedFoldersStores, path: string) {
  const pinnedFolders = stores.settingsStore.getState().settings.sidebar.pinnedFolders;
  const next = pinFolder(pinnedFolders, path);
  if (next === pinnedFolders && !isPinned(pinnedFolders, path)) {
    stores.notify(`You can pin up to ${MAX_PINNED_FOLDERS} folders`);
    return;
  }
  savePinnedFolders(stores, pinnedFolders, next);
}

export function unpinFolderInSettings(stores: PinnedFoldersStores, path: string) {
  const pinnedFolders = stores.settingsStore.getState().settings.sidebar.pinnedFolders;
  savePinnedFolders(stores, pinnedFolders, unpinFolder(pinnedFolders, path));
}

export function movePinnedFolderInSettings(stores: PinnedFoldersStores, path: string, step: PinnedFolderStep) {
  const pinnedFolders = stores.settingsStore.getState().settings.sidebar.pinnedFolders;
  savePinnedFolders(stores, pinnedFolders, movePinnedFolder(pinnedFolders, path, step));
}
