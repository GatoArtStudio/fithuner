import { selectTabLocation, tauriDirectoryGateway } from "../directory-browsing";
import { undoActionFromOperation, undoActionFromTransfer } from "./undo-actions";
import { bindFolderWatching } from "./bind-folder-watching";
import { startWorkspacePersistence } from "./bind-workspace-persistence";
import { buildPaletteItems } from "./palette-sources";
import { createBrowsingSessionFactory, type BrowsingSession } from "./browsing-session";
import { isTrashShownIn, openTrashView } from "./trash-view-actions";
import {
  isServerLocationShownIn,
  markConnectionTabsDisconnected,
  reopenConnectionTabs,
  SERVER_OPEN_UNAVAILABLE_MESSAGE,
} from "./remote-tabs";
import { bindRemoteConnections } from "./bind-remote-connections";
import { createRemoteConnectionsStore, tauriRemoteConnectionsGateway } from "../remote-connections";
import { createUpdatesStore, tauriUpdatesGateway } from "../app-updates";
import { createCommandPaletteStore } from "../command-palette";
import { tauriSearchGateway } from "../folder-search";
import { tauriFolderWatchGateway } from "../folder-watching";
import { tauriNativeDragGateway } from "../native-drag";
import { createFileClipboardStore, tauriFileClipboardGateway } from "../file-clipboard";
import { createFileOperationsStore, tauriFileOperationsGateway } from "../file-operations";
import { createFileTransferStore, isMoveWithinSameFolder, isValidDropTarget, tauriFileTransferGateway } from "../file-transfer";
import { createPlacesStore, tauriPlacesGateway } from "../navigation";
import { createDragSessionStore } from "../shared/drag-and-drop/drag-session-store";
import { findDropTargetAt, isDropBlockedAt } from "../shared/drag-and-drop/drop-targets";
import { createPreviewStore, tauriPreviewGateway } from "../file-preview";
import { createSettingsStore, tauriSettingsGateway } from "../settings";
import { createTrashStore, tauriTrashGateway } from "../trash-bin";
import { isRemoteLocation } from "../shared/locations";
import { createUndoStore } from "../undo-history";
import { createToastStore } from "../shared/notifications/toast-store";
import {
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
    createSession: createBrowsingSession,
    disposeSession: (session) => session.dispose(),
    currentPathOf: (session) => selectTabLocation(session.directoryBrowsingStore.getState()) ?? undefined,
  });
  const folderWatching = bindFolderWatching({
    workspaceStore,
    settingsStore,
    gateway: tauriFolderWatchGateway,
  });
  const activeSession = () => selectActiveSession(workspaceStore.getState());
  const activeDirectory = () => activeSession().directoryBrowsingStore.getState();
  const refreshAllSessions = async () => {
    const sessions = Object.values(workspaceStore.getState().sessions);
    await Promise.all(sessions.map((session) => session.directoryBrowsingStore.getState().refresh()));
  };

  /**
   * The only folder and selection that file actions may use. While the active session shows the trash,
   * the folder underneath is hidden, so every action gets no folder and no selection.
   */
  const isTrashShown = () => isTrashShownIn(activeSession());
  /** Servers are read only: a folder on a server gives no folder and no selection, like the trash does. */
  const isNoFolderShown = () => isTrashShown() || isServerLocationShownIn(activeSession());
  const actionTarget = {
    currentDirectoryPath: (): string | null => (isNoFolderShown() ? null : (activeDirectory().listing?.path ?? null)),
    selectedPaths: (): string[] => (isNoFolderShown() ? [] : activeDirectory().selectedPaths),
  };

  const trashStore = createTrashStore({
    gateway: tauriTrashGateway,
    onRestored: refreshAllSessions,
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

  const undoStore = createUndoStore({
    gateway: tauriFileOperationsGateway,
    afterChange: async () => {
      const sessions = Object.values(workspaceStore.getState().sessions);
      await Promise.all(sessions.map((session) => session.directoryBrowsingStore.getState().reload()));
      reloadTrashIfShown();
    },
    notify: (message, tone) => toastStore.getState().push(message, tone),
    isBlocked: isTrashShown,
  });
  const fileOperationsStore = createFileOperationsStore({
    gateway: tauriFileOperationsGateway,
    onCompleted: (event) => {
      undoStore.getState().record(undoActionFromOperation(event));
      if (event.type === "trashed") reloadTrashIfShown();
    },
    openUnavailableReason: (path) => (isRemoteLocation(path) ? SERVER_OPEN_UNAVAILABLE_MESSAGE : null),
    directory: {
      currentDirectoryPath: actionTarget.currentDirectoryPath,
      selectedPaths: actionTarget.selectedPaths,
      refresh: refreshAllSessions,
      selectEntry: (path) => activeDirectory().selectOnly(path),
    },
    notifyError: (message) => toastStore.getState().push(message, "error"),
    shouldConfirmTrash: () => settingsStore.getState().settings.browsing.confirmBeforeTrash,
  });

  const fileTransferStore = createFileTransferStore({
    gateway: tauriFileTransferGateway,
    refreshDirectory: refreshAllSessions,
    resolveDropTargetAt: findDropTargetAt,
    currentDirectoryPath: actionTarget.currentDirectoryPath,
    isDropBlockedAt: (x, y) => isDropBlockedAt(x, y) || isServerDropTargetAt(x, y),
    notify: (message, tone) => toastStore.getState().push(message, tone),
    onTransferFinished: (finished) => {
      const action = undoActionFromTransfer(finished);
      if (action) undoStore.getState().record(action);
    },
  });

  /** The one way the clipboard starts a transfer. Servers are read only, so a transfer that touches one never starts. */
  const startClipboardTransfer = (request: { sources: string[]; destinationDirectory: string; mode: "copy" | "move" }) => {
    if (isRemoteLocation(request.destinationDirectory) || request.sources.some(isRemoteLocation)) return Promise.resolve();
    return fileTransferStore.getState().startTransfer(request);
  };
  const fileClipboardStore = createFileClipboardStore({
    gateway: tauriFileClipboardGateway,
    directory: actionTarget,
    startTransfer: startClipboardTransfer,
    notifyError: (message) => toastStore.getState().push(message, "error"),
  });

  const dragSessionStore = createDragSessionStore();
  function isServerDropTargetAt(x: number, y: number): boolean {
    const target = findDropTargetAt(x, y);
    return target !== null && isRemoteLocation(target);
  }
  const dragAndDrop = {
    store: dragSessionStore,
    canDrop: (paths: string[], targetPath: string) =>
      !isRemoteLocation(targetPath) && !paths.some(isRemoteLocation) && isValidDropTarget(paths, targetPath),
    onDrop: ({ paths, targetPath, isCopy }: { paths: string[]; targetPath: string; isCopy: boolean }) => {
      if (isRemoteLocation(targetPath) || paths.some(isRemoteLocation)) return;
      if (!isCopy && isMoveWithinSameFolder(paths, targetPath)) return;
      void fileTransferStore.getState().startTransfer({
        sources: paths,
        destinationDirectory: targetPath,
        mode: isCopy ? "copy" : "move",
      });
    },
    onLeaveWindow: ({ paths, mode }: { paths: string[]; mode: "copy" | "move" }) => {
      if (paths.some(isRemoteLocation)) return;
      tauriNativeDragGateway.start(paths, mode).catch((failure: unknown) => {
        const reason = typeof failure === "object" && failure !== null && "message" in failure ? String(failure.message) : null;
        toastStore.getState().push(reason ?? "Could not drag the files out of Fithuner", "error");
      });
    },
  };

  async function connectBackendEvents() {
    const unsubscribes = await Promise.all([
      tauriFileTransferGateway.subscribeToTransfers(fileTransferStore.getState().handleEvent),
      tauriFileTransferGateway.subscribeToExternalDrags(fileTransferStore.getState().handleExternalDrag),
      tauriUpdatesGateway.subscribeToDownload(updatesStore.getState().handleDownloadEvent),
      tauriFolderWatchGateway.subscribe(folderWatching.handleFolderChanged),
      tauriNativeDragGateway.subscribeToFinished(() => void refreshAllSessions()),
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
    previewGateway: tauriPreviewGateway,
    settingsStore,
    placesStore,
    fileOperationsStore,
    fileTransferStore,
    fileClipboardStore,
    dragAndDrop,
    connectBackendEvents,
    startWorkspacePersistence: () =>
      startWorkspacePersistence({
        workspaceStore,
        settingsStore,
        gateway: createLocalStorageWorkspaceLayoutGateway(),
      }),
  };
}
