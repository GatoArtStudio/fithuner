import {
  createDirectoryBrowsingStore,
  type DirectoryBrowsingStore,
  type DirectoryError,
  type DirectoryGateway,
} from "../directory-browsing";
import { createSearchStore, type SearchGateway, type SearchStore } from "../folder-search";
import { createNavigationStore, type NavigationStore } from "../navigation";
import { isRemoteLocation } from "../shared/locations";
import type { SettingsStore } from "../settings";
import { createTrashViewStore, type TrashViewStore } from "../trash-bin";
import { bindSearch } from "./bind-search";
import { bindSettings } from "./bind-settings";

export interface BrowsingSession {
  id: string;
  directoryGateway: DirectoryGateway;
  directoryBrowsingStore: DirectoryBrowsingStore;
  navigationStore: NavigationStore;
  searchStore: SearchStore;
  trashViewStore: TrashViewStore;
  /** Ends when the start folder has loaded, with the error if it could not open. */
  started: Promise<DirectoryError | null>;
  dispose: () => void;
}

export interface BrowsingSessionDependencies {
  settingsStore: SettingsStore;
  directoryGateway: DirectoryGateway;
  searchGateway: SearchGateway;
}

export function createBrowsingSessionFactory({
  settingsStore,
  directoryGateway,
  searchGateway,
}: BrowsingSessionDependencies) {
  let sessionCount = 0;

  return function createBrowsingSession(startPath?: string): BrowsingSession {
    const directoryBrowsingStore = createDirectoryBrowsingStore(directoryGateway);
    directoryBrowsingStore.getState().setShowHidden(settingsStore.getState().settings.browsing.showHiddenFiles);
    const trashViewStore = createTrashViewStore();
    const navigationStore = createNavigationStore({
      openDirectory: (path) => {
        trashViewStore.getState().close();
        return directoryBrowsingStore.getState().openDirectory(path);
      },
    });
    const searchStore = createSearchStore({
      gateway: searchGateway,
      currentDirectoryPath: () => {
        const folder = directoryBrowsingStore.getState().listing?.path ?? null;
        return folder !== null && isRemoteLocation(folder) ? null : folder;
      },
    });

    const stopBindingSearch = bindSearch({ searchStore, directoryBrowsingStore });
    const stopBindingSettings = bindSettings({ settingsStore, directoryBrowsingStore });
    const started = navigationStore
      .getState()
      .navigateTo(startPath)
      .then(() => {
        const { listing, disconnectedPath, error } = directoryBrowsingStore.getState();
        const hasNothingOpen = listing === null && disconnectedPath === null;
        if (startPath !== undefined && hasNothingOpen) void navigationStore.getState().navigateTo(undefined);
        return error;
      });

    return {
      id: `session-${++sessionCount}`,
      directoryGateway,
      directoryBrowsingStore,
      navigationStore,
      searchStore,
      trashViewStore,
      started,
      dispose: () => {
        stopBindingSearch();
        stopBindingSettings();
        searchStore.getState().close();
      },
    };
  };
}
