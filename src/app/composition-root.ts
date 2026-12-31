import { selectTabLocation, tauriDirectoryGateway } from "../directory-browsing";
import { undoActionFromOperation, undoActionFromTransfer } from "./undo-actions";
import { bindFolderWatching } from "./bind-folder-watching";
import { bindOpenRequests } from "./bind-open-requests";
import { startWorkspacePersistence } from "./bind-workspace-persistence";
import { buildPaletteItems } from "./palette-sources";
import { createBrowsingSessionFactory, type BrowsingSession } from "./browsing-session";
import { isTrashShownIn, openTrashView } from "./trash-view-actions";
import {
  markConnectionTabsDisconnected,
  reopenConnectionTabs,
  withConnectionLossReported,
} from "./remote-tabs";
import { createServerFileOpener, isWindowsUserAgent } from "./open-server-file";
import { bindRemoteConnections } from "./bind-remote-connections";
import {
  applySearchChange,
  bindRenameToSearchResults,
  searchChangeOfOperation,
  searchChangeOfTransfer,
} from "./bind-search-results";
import {
  connectionNameOf as nameOfConnection,
  createRemoteConnectionsStore,
  tauriRemoteConnectionsGateway,
} from "../remote-connections";
import { createUpdatesStore, tauriUpdatesGateway } from "../app-updates";
import { createCommandPaletteStore } from "../command-palette";
import { tauriSearchGateway } from "../folder-search";
import { tauriFolderWatchGateway } from "../folder-watching";
import { tauriOpenRequestsGateway } from "../open-requests";
import { tauriNativeDragGateway } from "../native-drag";
import { createFileClipboardStore, tauriFileClipboardGateway } from "../file-clipboard";
import { createFileOperationsStore, tauriFileOperationsGateway, withoutServerTrash } from "../file-operations";
import {
  createFileTransferStore,
  isMoveWithinSameFolder,
  isValidDropTarget,
  resolveDropMode,
  tauriFileTransferGateway,
} from "../file-transfer";
import { createPlacesStore, tauriPlacesGateway } from "../navigation";
import { restoreNextPointerDown } from "../shared/drag-and-drop/restore-next-pointer-down";
import { createReturningDrag } from "../shared/drag-and-drop/returning-drag";
import { createDragSessionStore } from "../shared/drag-and-drop/drag-session-store";
import type { DragModifiers, DropRequest, LeaveWindowRequest } from "../shared/drag-and-drop/DragAndDropContext";
import { findDropTargetAt, findTabIdAt, isDropBlockedAt } from "../shared/drag-and-drop/drop-targets";
import { createPreviewStore, tauriPreviewGateway } from "../file-preview";
import { createSettingsStore, tauriSettingsGateway } from "../settings";
import { createTrashStore, tauriTrashGateway } from "../trash-bin";
import {
  connectionIdOf,
  describeLocation,
  describeLocationsIn,
  describePath,
  isRemoteLocation,
  trimTrailingSeparator,
  withoutNestedPaths,
} from "../shared/locations";
import { createUndoStore } from "../undo-history";
import { createToastStore } from "../shared/notifications/toast-store";
import {
  activePaneOf,
  activeTabOf,
  createLocalStorageWorkspaceLayoutGateway,
  createWorkspaceStore,
  selectActiveSession,
} from "../workspace";

export function composeApplication() {
  const toastStore = createToastStore();
  const settingsStore = createSettingsStore({
    gateway: tauriSettingsGateway,
    notifyError: (message) => toastStore.getState().push(message, "error"),
  });
  const placesStore = createPlacesStore({ placesGateway: tauriPlacesGateway });
  const createBrowsingSession = createBrowsingSessionFactory({
    settingsStore,
    directoryGateway: tauriDirectoryGateway,
    searchGateway: tauriSearchGateway,
  });
  const workspaceStore = createWorkspaceStore<BrowsingSession>({
    createSession: (startPath) => {
      const session = createBrowsingSession(startPath);
      const stopBindingRename = bindRenameToSearchResults({
        searchStore: session.searchStore,
        // Only the active tab shows the rename field, so changes in other tabs must not cancel it.
        renamingPath: () => (activeSession().id === session.id ? fileOperationsStore.getState().renamingPath : null),
        cancelRename: () => fileOperationsStore.getState().cancelRename(),
      });
      return {
        ...session,
        dispose: () => {
          stopBindingRename();
          session.dispose();
        },
      };
    },
    disposeSession: (session) => session.dispose(),
    currentPathOf: (session) => selectTabLocation(session.directoryBrowsingStore.getState()) ?? undefined,
  });
  const folderWatching = bindFolderWatching({
    workspaceStore,
    settingsStore,
    gateway: tauriFolderWatchGateway,
  });
  const openRequests = bindOpenRequests({
    workspaceStore,
    settingsStore,
    gateway: tauriOpenRequestsGateway,
    notifyError: (message) => toastStore.getState().push(message, "error"),
  });
  const activeSession = () => selectActiveSession(workspaceStore.getState());
  const openSearchStores = () => Object.values(workspaceStore.getState().sessions).map((session) => session.searchStore);
  /** A drag held over an inactive tab opens it. The active tab is left alone, so no state changes for it. */
  const openTab = (tabId: string) => {
    const { workspace, activateTab } = workspaceStore.getState();
    if (activeTabOf(activePaneOf(workspace)).id !== tabId) activateTab(tabId);
  };
  const activeDirectory = () => activeSession().directoryBrowsingStore.getState();
  /** Reloads the local folders, and the server folders among `touchedFolders`, which keep their selection. */
  const refreshAfterChange = async (touchedFolders: string[] = []) => {
    const touched = new Set(touchedFolders.map(trimTrailingSeparator));
    const sessions = Object.values(workspaceStore.getState().sessions);
    await Promise.all(
      sessions.map(async (session) => {
        const directory = session.directoryBrowsingStore.getState();
        const location = selectTabLocation(directory);
        if (location !== null && isRemoteLocation(location)) {
          if (touched.has(trimTrailingSeparator(location))) await directory.reload();
          return;
        }
        await directory.refresh();
      }),
    );
  };

  /** The name a person sees for a server, or the unknown name while the connection list is still loading. */
  const connectionNameOfId = (connectionId: string) =>
    nameOfConnection(remoteConnectionsStore.getState().connections, connectionId);
  const describeLocationOf = (location: string) => describeLocation(location, connectionNameOfId);
  const describeMessage = (message: string) => describeLocationsIn(message, connectionNameOfId);
  const notifyError = (message: string) => toastStore.getState().push(describeMessage(message), "error");

  /**
   * The only folder and selection that file actions may use. While the active session shows the trash,
   * the folder underneath is hidden. A tab that shows a server folder without a connection has no listing,
   * so it gives no folder and no selection either.
   */
  const isTrashShown = () => isTrashShownIn(activeSession());
  const isSearchShown = () => activeSession().searchStore.getState().isOpen;
  /** The folder that files dropped from other applications go to: the listed folder, unless the trash is shown. */
  const dropFolderPath = (): string | null => (isTrashShown() ? null : (activeDirectory().listing?.path ?? null));
  const lastOf = (paths: string[]): string | null => paths[paths.length - 1] ?? null;
  const actionTarget = {
    currentDirectoryPath: (): string | null => (isTrashShown() || isSearchShown() ? null : dropFolderPath()),
    selectedPaths: (): string[] => {
      if (isTrashShown()) return [];
      if (isSearchShown()) return withoutNestedPaths(activeSession().searchStore.getState().selectedPaths);
      return activeDirectory().listing === null ? [] : activeDirectory().selectedPaths;
    },
    cursorPath: (): string | null => {
      if (isTrashShown()) return null;
      if (isSearchShown()) return lastOf(activeSession().searchStore.getState().selectedPaths);
      return lastOf(activeDirectory().selectedPaths);
    },
  };

  const trashStore = createTrashStore({
    gateway: tauriTrashGateway,
    onRestored: async () => {
      await refreshAfterChange();
      applySearchChange(openSearchStores(), { type: "reload" });
    },
    notify: (message, tone) => toastStore.getState().push(message, tone),
  });
  const reloadTrashIfShown = () => {
    const isAnyTrashShown = Object.values(workspaceStore.getState().sessions).some(isTrashShownIn);
    if (isAnyTrashShown) void trashStore.getState().load();
  };
  const openTrash = () => {
    if (trashStore.getState().isAvailable === false) {
      void trashStore.getState().openSystemTrash();
      return;
    }
    fileOperationsStore.getState().cancelRename();
    void openTrashView(activeSession(), trashStore);
  };

  /** Server files never reach the trash, so every change to them goes through the guard. */
  const fileOperationsGateway = withoutServerTrash(tauriFileOperationsGateway);
  const undoStore = createUndoStore({
    gateway: fileOperationsGateway,
    afterChange: async () => {
      const sessions = Object.values(workspaceStore.getState().sessions);
      await Promise.all(sessions.map((session) => session.directoryBrowsingStore.getState().reload()));
      reloadTrashIfShown();
      applySearchChange(openSearchStores(), { type: "reload" });
    },
    notify: (message, tone) => toastStore.getState().push(describeMessage(message), tone),
    isBlocked: isTrashShown,
  });
  const markTabsOfPathDisconnected = (path: string) => {
    const connectionId = connectionIdOf(path);
    if (connectionId !== null) markConnectionTabsDisconnected(workspaceStore.getState().sessions, connectionId);
  };
  const fileOperationsStore = createFileOperationsStore({
    gateway: fileOperationsGateway,
    onCompleted: (event) => {
      const action = undoActionFromOperation(event);
      if (action) undoStore.getState().record(action);
      if (event.type === "trashed") reloadTrashIfShown();
      const searchChange = searchChangeOfOperation(event);
      if (searchChange) applySearchChange(openSearchStores(), searchChange);
    },
    openServerFile: (path) => openServerFile(path),
    directory: {
      currentDirectoryPath: actionTarget.currentDirectoryPath,
      selectedPaths: actionTarget.selectedPaths,
      cursorPath: actionTarget.cursorPath,
      refresh: refreshAfterChange,
      selectEntry: (path) => {
        if (isSearchShown()) activeSession().searchStore.getState().selectOnly(path);
        else activeDirectory().selectOnly(path);
      },
    },
    notifyError,
    shouldConfirmTrash: () => settingsStore.getState().settings.browsing.confirmBeforeTrash,
    connectionNameOf: connectionNameOfId,
    onNotConnected: markTabsOfPathDisconnected,
  });

  const fileTransferStore = createFileTransferStore({
    gateway: tauriFileTransferGateway,
    refreshDirectory: refreshAfterChange,
    resolveDropTargetAt: findDropTargetAt,
    currentDirectoryPath: dropFolderPath,
    isDropBlockedAt,
    resolveTabIdAt: findTabIdAt,
    openTab,
    notify: (message, tone) => toastStore.getState().push(describeMessage(message), tone),
    onTransferFinished: (finished) => {
      const action = undoActionFromTransfer(finished);
      if (action) undoStore.getState().record(action);
      const searchChange = searchChangeOfTransfer(finished);
      if (searchChange) applySearchChange(openSearchStores(), searchChange);
    },
    describeLocation: describeLocationOf,
    onNotConnected: markTabsOfPathDisconnected,
  });

  const openServerFile = createServerFileOpener({
    gateway: fileOperationsGateway,
    openingRunsScripts: isWindowsUserAgent(navigator.userAgent),
    startTransfer: (request, options) => fileTransferStore.getState().startTransfer(request, options),
    notify: (message, tone) => toastStore.getState().push(describeMessage(message), tone),
    onNotConnected: markTabsOfPathDisconnected,
  });

  const fileClipboardStore = createFileClipboardStore({
    gateway: tauriFileClipboardGateway,
    directory: actionTarget,
    startTransfer: async (request) => {
      await fileTransferStore.getState().startTransfer(request);
    },
    notifyError,
  });

  // Only there can the keys be read during a system drag, so elsewhere files that come back are copied.
  const isLinux = navigator.userAgent.includes("Linux");
  const dragSessionStore = createDragSessionStore();
  const dragAndDrop = {
    store: dragSessionStore,
    canDrop: (paths: string[], targetPath: string) => isValidDropTarget(paths, targetPath),
    modeFor: (paths: string[], targetPath: string, modifiers: DragModifiers) =>
      resolveDropMode(paths, targetPath, modifiers),
    describeLocation: describeLocationOf,
    onDrop: ({ paths, targetPath, mode }: DropRequest) => {
      if (mode === "move" && isMoveWithinSameFolder(paths, targetPath)) return;
      void fileTransferStore.getState().startTransfer({ sources: paths, destinationDirectory: targetPath, mode });
    },
    /** Server files cannot be carried to other applications, so a drag of them stays inside Fithuner. */
    onOpenTab: openTab,
    canLeaveWindow: (paths: string[]) => !paths.some(isRemoteLocation),
    leavesAtWindowEdge: isLinux,
    onLeaveWindow: ({ paths, label, mode }: LeaveWindowRequest) => {
      if (paths.some(isRemoteLocation)) return;
      if (isLinux) returningDrag.begin({ paths, label });
      tauriNativeDragGateway.start(paths, mode).catch((failure: unknown) => {
        returningDrag.end();
        const reason = typeof failure === "object" && failure !== null && "message" in failure ? String(failure.message) : null;
        toastStore.getState().push(reason ?? "Could not drag the files out of Fithuner", "error");
      });
    },
  };
  const returningDrag = createReturningDrag(dragAndDrop);

  async function connectBackendEvents() {
    const unsubscribes = await Promise.all([
      tauriFileTransferGateway.subscribeToTransfers(fileTransferStore.getState().handleEvent),
      tauriFileTransferGateway.subscribeToExternalDrags((event) => {
        if (!returningDrag.handle(event)) fileTransferStore.getState().handleExternalDrag(event);
      }),
      tauriUpdatesGateway.subscribeToDownload(updatesStore.getState().handleDownloadEvent),
      tauriFolderWatchGateway.subscribe(folderWatching.handleFolderChanged),
      tauriNativeDragGateway.subscribeToKeys(returningDrag.setModifiers),
      tauriNativeDragGateway.subscribeToFinished(() => {
        returningDrag.end();
        restoreNextPointerDown();
        void refreshAfterChange();
      }),
      tauriOpenRequestsGateway.subscribe(() => void openRequests.takeWaiting()),
      tauriSearchGateway.subscribe((event) => {
        for (const session of Object.values(workspaceStore.getState().sessions)) {
          session.searchStore.getState().handleEvent(event);
        }
      }),
    ]);
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }

  const previewStore = createPreviewStore();
  const updatesStore = createUpdatesStore({
    gateway: tauriUpdatesGateway,
    shouldCheckOnStartup: () => settingsStore.getState().settings.updates.checkOnStartup,
    shouldDownloadAutomatically: () => settingsStore.getState().settings.updates.autoDownload,
    notifyReady: (version) =>
      toastStore
        .getState()
        .push(`Version ${version} is ready to install. Open Settings > Updates to restart.`, "info"),
  });

  const remoteConnectionsStore = createRemoteConnectionsStore({
    gateway: tauriRemoteConnectionsGateway,
    notify: (message, tone) => toastStore.getState().push(message, tone),
    homePath: () => placesStore.getState().places.find((place) => place.kind === "home")?.path ?? null,
    tabs: {
      activeSessionId: () => activeSession().id,
      locationOf: (sessionId) => {
        const session = workspaceStore.getState().sessions[sessionId];
        return session === undefined ? undefined : selectTabLocation(session.directoryBrowsingStore.getState());
      },
      openLocation: async (sessionId, location) => {
        const session = workspaceStore.getState().sessions[sessionId];
        if (!session) return "failed";
        await session.navigationStore.getState().navigateTo(location);
        const directory = session.directoryBrowsingStore.getState();
        if (directory.disconnectedPath !== null) return "disconnected";
        return directory.listing === null ? "failed" : "opened";
      },
    },
    onConnectionClosed: (connectionId) => markConnectionTabsDisconnected(workspaceStore.getState().sessions, connectionId),
    onConnectionOpened: (connectionId) => reopenConnectionTabs(workspaceStore.getState().sessions, connectionId),
  });
  bindRemoteConnections({ workspaceStore, load: () => remoteConnectionsStore.getState().load() });

  const paletteStores = {
    activeSession,
    describePath: (location: string) => describePath(location, connectionNameOfId),
    notify: (message: string) => toastStore.getState().push(message),
    placesStore,
    fileOperationsStore,
    fileClipboardStore,
    settingsStore,
    previewStore,
    updatesStore,
    workspaceStore,
    fileTransferStore,
    undoStore,
    trashStore,
    openTrash,
  };
  const commandPaletteStore = createCommandPaletteStore({
    getItems: (query) => buildPaletteItems(paletteStores, query),
  });

  return {
    toastStore,
    remoteConnectionsStore,
    trashStore,
    openTrash,
    reloadTrashIfShown,
    previewStore,
    updatesStore,
    workspaceStore,
    undoStore,
    commandPaletteStore,
    previewGateway: withConnectionLossReported(tauriPreviewGateway, markTabsOfPathDisconnected),
    settingsStore,
    placesStore,
    fileOperationsStore,
    fileTransferStore,
    fileClipboardStore,
    dragAndDrop,
    connectBackendEvents,
    takeOpenRequests: openRequests.start,
    startWorkspacePersistence: () =>
      startWorkspacePersistence({
        workspaceStore,
        settingsStore,
        gateway: createLocalStorageWorkspaceLayoutGateway(),
      }),
  };
}
