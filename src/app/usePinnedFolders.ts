import { isPinned, type PinnedFolderStep } from "../navigation";
import { useSettings, useSettingsStore } from "../settings";
import { useToasts } from "../shared/notifications/ToastContext";
import {
  movePinnedFolderInSettings,
  pinFolderInSettings,
  unpinFolderInSettings,
} from "./pinned-folders-actions";

export function usePinnedFolders() {
  const settingsStore = useSettingsStore();
  const pushToast = useToasts((state) => state.push);
  const pinnedFolders = useSettings((state) => state.settings.sidebar.pinnedFolders);
  const stores = { settingsStore, notify: (message: string) => pushToast(message, "info") };

  return {
    pinnedFolders,
    isPinned: (path: string) => isPinned(pinnedFolders, path),
    pin: (path: string) => pinFolderInSettings(stores, path),
    unpin: (path: string) => unpinFolderInSettings(stores, path),
    move: (path: string, step: PinnedFolderStep) => movePinnedFolderInSettings(stores, path, step),
  };
}
