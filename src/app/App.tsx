import { useCallback, useEffect, useMemo, useState } from "react";
import { UpdateBadge, UpdatesProvider, UpdatesSection, useUpdates } from "../app-updates";
import {
  CommandPalette,
  CommandPaletteProvider,
  useCommandPaletteShortcuts,
} from "../command-palette";
import {
  useSearch,
  useSearchSelectionShortcuts,
  useSearchShortcuts,
  useSelectedSearchResult,
} from "../folder-search";
import {
  PreviewPanel,
  PreviewProvider,
  QuickLook,
  usePreviewLayout,
  usePreviewShortcuts,
  type PreviewTarget,
} from "../file-preview";
import {
  FileClipboardProvider,
  useClipboardShortcuts,
} from "../file-clipboard";
import {
  selectTabLocation,
  useDirectoryBrowsing,
  useSelectedEntry,
  useSelectionCount,
  useSelectionShortcuts,
  useVisibleEntries,
} from "../directory-browsing";
import {
  EntryContextMenu,
  FileOperationsProvider,
  DeleteConfirmationDialog,
  useFileOperationShortcuts,
  useFileOperations,
} from "../file-operations";
import {
  ConflictDialog,
  ExternalDropOverlay,
  FileTransferProvider,
  TransferPanel,
  useFileTransfer,
} from "../file-transfer";
import {
  PlacesProvider,
  Sidebar,
  pinnedFolderLabel,
  usePathEditShortcut,
  usePlaces,
  useNavigationShortcuts,
} from "../navigation";
import { connectionIdOf, isRemoteLocation, serverPathOf } from "../shared/locations";
import {
  SettingsButton,
  SettingsProvider,
  SettingsView,
  useApplyTheme,
  useSettings,
  useSettingsShortcut,
} from "../settings";
import { TrashConfirmationDialog, TrashProvider, useTrash, useTrashView } from "../trash-bin";
import {
  NetworkSection,
  RemoteConnectionDialogs,
  RemoteConnectionsProvider,
  connectionNameOf,
  useRemoteConnections,
} from "../remote-connections";
import { UndoProvider, useUndoShortcuts } from "../undo-history";
import { WorkspaceProvider, selectActiveSession, useWorkspace, useWorkspaceShortcuts } from "../workspace";
import { DragAndDropProvider } from "../shared/drag-and-drop/DragAndDropContext";
import { DragPreview } from "../shared/drag-and-drop/DragPreview";
import { ToastProvider } from "../shared/notifications/ToastContext";
import { ToastViewport } from "../shared/notifications/ToastViewport";
import { ActiveSession } from "./ActiveSession";
import type { BrowsingSession } from "./browsing-session";
import { useEntryMenuItems } from "./useEntryMenuItems";
import { useSearchResultActions } from "./useSearchResultActions";
import { usePinnedFolders } from "./usePinnedFolders";
import { WorkspaceView } from "./WorkspaceView";
import { composeApplication } from "./composition-root";
import styles from "./App.module.css";

interface ExplorerProps {
  connectBackendEvents: () => Promise<() => void>;
  startWorkspacePersistence: () => () => void;
  takeOpenRequests: () => Promise<void>;
  openTrash: () => void;
  reloadTrashIfShown: () => void;
}

function Explorer({
  connectBackendEvents,
  startWorkspacePersistence,
  takeOpenRequests,
  openTrash,
  reloadTrashIfShown,
}: ExplorerProps) {
  const loadPlaces = usePlaces((state) => state.load);
  const openEntry = useFileOperations((state) => state.openEntry);
  const renamingPath = useFileOperations((state) => state.renamingPath);
  const isDialogOpen = useFileOperations((state) => state.pendingDeletion !== null);
  const isTrashDialogOpen = useTrash((state) => state.pendingPurge !== null);
  const isConflictDialogOpen = useFileTransfer((state) => state.transfers.some((transfer) => transfer.pendingConflict !== null));
  const activeSession = useWorkspace<BrowsingSession, BrowsingSession>(selectActiveSession);
  const renderEntryMenuItems = useEntryMenuItems(useSearchResultActions(activeSession));
  const pinning = usePinnedFolders();
  const loadSettings = useSettings((state) => state.load);
  const runStartupCheck = useUpdates((state) => state.runStartupCheck);
  const isSettingsOpen = useSettings((state) => state.isOpen);
  const isServerShown = useDirectoryBrowsing((state) => {
    const location = selectTabLocation(state);
    return location !== null && isRemoteLocation(location);
  });
  const connections = useRemoteConnections((state) => state.connections);
  const loadRemoteConnections = useRemoteConnections((state) => state.load);
  const isConnectionDialogOpen = useRemoteConnections((state) => state.dialog !== null);
  const pinnedLabelOf = useCallback(
    (path: string) => {
      const connectionId = connectionIdOf(path);
      if (connectionId !== null && serverPathOf(path) === "/") return connectionNameOf(connections, connectionId);
      return pinnedFolderLabel(path);
    },
    [connections],
  );
  useApplyTheme();
  useSettingsShortcut();
  const selectedEntry = useSelectedEntry();
  const directorySelectionCount = useSelectionCount();
  const isSearchOpen = useSearch((state) => state.isOpen);
  const moveSearchSelection = useSearch((state) => state.moveSelection);
  const selectedResult = useSelectedSearchResult();
  const isTrashOpen = useTrashView((state) => state.isOpen);
  const reloadTrash = useTrash((state) => state.load);
  const loadTrashAvailability = useTrash((state) => state.loadAvailability);
  const refreshDirectory = useDirectoryBrowsing((state) => state.refresh);
  const refreshOpenView = useCallback(() => {
    if (isTrashOpen) void reloadTrash();
    else void refreshDirectory();
  }, [isTrashOpen, reloadTrash, refreshDirectory]);
  const previewSource = isSearchOpen ? selectedResult : isTrashOpen ? null : selectedEntry;
  const searchSelectionCount = useSearch((state) => state.selectedPaths.length);
  const previewedResultCount = selectedResult ? 1 : 0;
  const selectionCount = isSearchOpen ? Math.max(searchSelectionCount, previewedResultCount) : isTrashOpen ? 0 : directorySelectionCount;
  const previewLayout = usePreviewLayout();
  const previewTarget = useMemo<PreviewTarget | null>(
    () =>
      previewSource && {
        path: previewSource.path,
        name: previewSource.name,
        kind: previewSource.kind,
        sizeInBytes: previewSource.sizeInBytes,
        modifiedAtMillis: previewSource.modifiedAtMillis,
      },
    [previewSource],
  );
  const visibleEntries = useVisibleEntries();
  const selectOnly = useDirectoryBrowsing((state) => state.selectOnly);
  usePreviewShortcuts(isSettingsOpen || isTrashOpen || isConnectionDialogOpen);
  useSearchShortcuts(isSettingsOpen || isTrashOpen || isServerShown || isConnectionDialogOpen);
  useCommandPaletteShortcuts(isSettingsOpen || isConnectionDialogOpen);
  useNavigationShortcuts(isSettingsOpen || isSearchOpen || isConnectionDialogOpen, refreshOpenView);
  usePathEditShortcut(
    isSettingsOpen || isDialogOpen || isTrashDialogOpen || isConflictDialogOpen || renamingPath !== null || isConnectionDialogOpen,
  );
  useWorkspaceShortcuts(isSettingsOpen || isConnectionDialogOpen);
  useUndoShortcuts(isDialogOpen || renamingPath !== null || isSettingsOpen || isTrashOpen || isConnectionDialogOpen);
  useSearchSelectionShortcuts(
    !isSearchOpen || isDialogOpen || renamingPath !== null || isSettingsOpen || isTrashOpen || isConnectionDialogOpen,
  );
  useFileOperationShortcuts(isSettingsOpen || isTrashOpen || isConnectionDialogOpen);
  useClipboardShortcuts(isDialogOpen || renamingPath !== null || isSettingsOpen || isTrashOpen || isConnectionDialogOpen);
  useSelectionShortcuts(
    isDialogOpen ||
      renamingPath !== null ||
      isSettingsOpen ||
      isSearchOpen ||
      isTrashOpen ||
      isTrashDialogOpen ||
      isConflictDialogOpen ||
      isConnectionDialogOpen,
  );

  useEffect(() => {
    let isDisposed = false;
    let disconnect: (() => void) | undefined;
    void connectBackendEvents().then((unsubscribe) => {
      if (isDisposed) unsubscribe();
      else disconnect = unsubscribe;
    });
    return () => {
      isDisposed = true;
      disconnect?.();
    };
  }, [connectBackendEvents]);

  useEffect(() => {
    let isDisposed = false;
    let stopPersistence: (() => void) | undefined;
    void loadSettings().then(() => {
      if (isDisposed) return;
      stopPersistence = startWorkspacePersistence();
      void takeOpenRequests();
      return runStartupCheck();
    });
    return () => {
      isDisposed = true;
      stopPersistence?.();
    };
  }, [loadSettings, runStartupCheck, startWorkspacePersistence, takeOpenRequests]);

  useEffect(() => {
    void loadPlaces();
  }, [loadPlaces]);

  useEffect(() => {
    void loadRemoteConnections();
  }, [loadRemoteConnections]);

  useEffect(() => {
    void loadTrashAvailability();
  }, [loadTrashAvailability]);

  useEffect(() => {
    window.addEventListener("focus", reloadTrashIfShown);
    return () => window.removeEventListener("focus", reloadTrashIfShown);
  }, [reloadTrashIfShown]);

  function stepQuickLook(delta: 1 | -1) {
    if (isTrashOpen) return;
    if (isSearchOpen) {
      moveSearchSelection(delta);
      return;
    }
    const currentIndex = visibleEntries.findIndex((entry) => entry.path === selectedEntry?.path);
    const next = visibleEntries[currentIndex + delta];
    if (next) selectOnly(next.path);
  }

  return (
    <>
      <div className={styles.shell} hidden={isSettingsOpen}>
        <Sidebar
          footer={<SettingsButton adornment={<UpdateBadge />} />}
          pinnedFolders={pinning.pinnedFolders}
          onUnpinFolder={pinning.unpin}
          onMovePinnedFolder={pinning.move}
          trash={{ isOpen: isTrashOpen, onOpen: openTrash }}
          network={<NetworkSection />}
          pinnedFolderLabelOf={pinnedLabelOf}
        />
        <main className={styles.main}>
          <div
            className={styles.content}
            data-panel={previewLayout.isPanelVisible ? previewLayout.position : "none"}
            style={{ "--panel-size": `${previewLayout.sizePx}px` } as React.CSSProperties}
          >
            <div className={styles.workspaceArea}>
              <WorkspaceView />
            </div>
            <PreviewPanel
              target={previewTarget}
              selectionCount={selectionCount}
              onOpenExternally={(path) => void openEntry(path)}
            />
          </div>
        </main>
      </div>
      {isSettingsOpen && (
        <SettingsView
          extraSections={[{ id: "updates", label: "Updates", content: <UpdatesSection /> }]}
        />
      )}
      <EntryContextMenu renderExtraItems={renderEntryMenuItems} />
      <DeleteConfirmationDialog />
      <TrashConfirmationDialog />
      <RemoteConnectionDialogs />
      <ConflictDialog />
      <CommandPalette />
      <QuickLook
        target={previewTarget}
        onStep={stepQuickLook}
        onOpenExternally={(path) => void openEntry(path)}
      />
      <TransferPanel />
      <ExternalDropOverlay />
      <DragPreview />
      <ToastViewport />
    </>
  );
}

export function App() {
  const [application] = useState(composeApplication);

  return (
    <ToastProvider store={application.toastStore}>
      <RemoteConnectionsProvider store={application.remoteConnectionsStore}>
      <SettingsProvider store={application.settingsStore}>
      <CommandPaletteProvider store={application.commandPaletteStore}>
      <UpdatesProvider store={application.updatesStore}>
      <PreviewProvider store={application.previewStore} gateway={application.previewGateway}>
      <WorkspaceProvider store={application.workspaceStore}>
      <UndoProvider store={application.undoStore}>
      <ActiveSession workspaceStore={application.workspaceStore}>
        <TrashProvider store={application.trashStore}>
        <PlacesProvider store={application.placesStore}>
          <FileOperationsProvider store={application.fileOperationsStore}>
            <FileTransferProvider store={application.fileTransferStore}>
              <FileClipboardProvider store={application.fileClipboardStore}>
                <DragAndDropProvider {...application.dragAndDrop}>
                  <Explorer
                    connectBackendEvents={application.connectBackendEvents}
                    startWorkspacePersistence={application.startWorkspacePersistence}
                    takeOpenRequests={application.takeOpenRequests}
                    openTrash={application.openTrash}
                    reloadTrashIfShown={application.reloadTrashIfShown}
                  />
                </DragAndDropProvider>
              </FileClipboardProvider>
            </FileTransferProvider>
          </FileOperationsProvider>
        </PlacesProvider>
        </TrashProvider>
      </ActiveSession>
      </UndoProvider>
      </WorkspaceProvider>
      </PreviewProvider>
      </UpdatesProvider>
      </CommandPaletteProvider>
      </SettingsProvider>
      </RemoteConnectionsProvider>
    </ToastProvider>
  );
}
