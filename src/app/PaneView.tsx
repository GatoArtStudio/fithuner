import { useCallback, useRef } from "react";
import {
  DirectoryList,
  FolderStatusBar,
  ShowHiddenToggle,
  selectTabLocation,
  useDirectoryBrowsing,
  type FileEntry,
} from "../directory-browsing";
import {
  connectionNameOf as nameOfConnection,
  RemoteDisconnectedView,
  RemoteFolderErrorView,
  useRemoteConnections,
} from "../remote-connections";
import { useFileClipboard } from "../file-clipboard";
import { InlineRenameInput, useFileOperations } from "../file-operations";
import { connectionIdOf, isRemoteLocation, nameOf, serverPathOf } from "../shared/locations";
import { PreviewToggleButton, usePreview, usePreviewLayout } from "../file-preview";
import {
  SearchBar,
  SearchResults,
  SearchStatusBar,
  SearchToggleButton,
  useSearch,
  useSelectedSearchResult,
  type SearchResultsHandle,
} from "../folder-search";
import {
  NavigationControls,
  PathBar,
  usePlaces,
  useHistoryMouseButtons,
  useNavigation,
  type PathSubmitOutcome,
} from "../navigation";
import { SplitToggleButton, TabBar, useWorkspace } from "../workspace";
import { TrashView, useTrash, useTrashView } from "../trash-bin";
import type { BrowsingSession } from "./browsing-session";
import { goToTypedPath } from "./go-to-typed-path";
import { useSearchResultActions } from "./useSearchResultActions";
import { useTabDropPaths } from "./useTabDropPaths";
import { SessionProviders } from "./SessionProviders";
import { TabTitle } from "./TabTitle";
import styles from "./PaneView.module.css";

interface PaneContentProps {
  paneId: string;
  isActive: boolean;
  session: BrowsingSession;
}

function PaneContent({ paneId, isActive, session }: PaneContentProps) {
  const activatePane = useWorkspace((state) => state.activatePane);
  const navigateTo = useNavigation((state) => state.navigateTo);
  const openEntry = useFileOperations((state) => state.openEntry);
  const openContextMenu = useFileOperations((state) => state.openContextMenu);
  const searchActions = useSearchResultActions(session);
  const renamingPath = useFileOperations((state) => state.renamingPath);
  const cutPaths = useFileClipboard((state) => state.cutPaths);
  const isSearchOpen = useSearch((state) => state.isOpen);
  const closeSearch = useSearch((state) => state.close);
  const selectedResult = useSelectedSearchResult();
  const currentFolderPath = useDirectoryBrowsing(selectTabLocation);
  const isDisconnected = useDirectoryBrowsing((state) => state.listing === null && state.disconnectedPath !== null);
  const disconnectedPath = useDirectoryBrowsing((state) => state.disconnectedPath);
  const failedPath = useDirectoryBrowsing((state) => (state.listing === null ? state.failedPath : null));
  const loadError = useDirectoryBrowsing((state) => state.error);
  const connections = useRemoteConnections((state) => state.connections);
  const connectionNameOf = useCallback((connectionId: string) => nameOfConnection(connections, connectionId), [connections]);
  const isServerShown = currentFolderPath !== null && isRemoteLocation(currentFolderPath);
  const openQuickLook = usePreview((state) => state.openQuickLook);
  const { isQuickLookEnabled } = usePreviewLayout();
  const resultsRef = useRef<SearchResultsHandle>(null);
  const listAreaRef = useRef<HTMLDivElement>(null);
  const homePath = usePlaces((state) => state.places.find((place) => place.kind === "home")?.path ?? null);
  const historyMouseButtons = useHistoryMouseButtons(isSearchOpen);
  const isTrashOpen = useTrashView((state) => state.isOpen);
  const reloadTrash = useTrash((state) => state.load);
  const tabDropPaths = useTabDropPaths(paneId);

  function handleOpenEntry(entry: FileEntry) {
    if (entry.kind === "directory") void navigateTo(entry.path);
    else void openEntry(entry.path);
  }

  function submitTypedPath(text: string, editId: number): Promise<PathSubmitOutcome> {
    return goToTypedPath(text, {
      directoryGateway: session.directoryGateway,
      navigationStore: session.navigationStore,
      directoryBrowsingStore: session.directoryBrowsingStore,
      closeSearch,
      homePath,
      connectionId: currentFolderPath === null ? null : connectionIdOf(currentFolderPath),
      isCurrent: () => {
        const navigation = session.navigationStore.getState();
        return navigation.isEditingPath && navigation.pathEditId === editId;
      },
    });
  }

  function focusFileList() {
    listAreaRef.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus();
  }

  return (
    <section
      className={styles.pane}
      aria-label="Folder pane"
      data-active={isActive}
      data-drop-blocked={isTrashOpen ? "true" : undefined}
      onMouseDownCapture={() => activatePane(paneId)}
      onFocusCapture={() => activatePane(paneId)}
      {...historyMouseButtons}
    >
      <TabBar
        paneId={paneId}
        isActivePane={isActive}
        dropPaths={tabDropPaths}
        renderTitle={(tab) => <TabTitle sessionId={tab.sessionId} />}
      />
      <header className={styles.toolbar}>
        <NavigationControls onRefresh={isTrashOpen ? () => void reloadTrash() : undefined} />
        <PathBar
          currentPath={currentFolderPath}
          editPath={currentFolderPath === null ? null : (serverPathOf(currentFolderPath) ?? currentFolderPath)}
          connectionNameOf={connectionNameOf}
          label={isTrashOpen ? "Trash" : undefined}
          onSubmit={submitTypedPath}
          onFinished={focusFileList}
        />
        {!isTrashOpen && (
          <>
            <ShowHiddenToggle />
            {!isServerShown && <SearchToggleButton />}
            <PreviewToggleButton />
          </>
        )}
        <SplitToggleButton />
      </header>
      {isSearchOpen && (
        <SearchBar
          folderName={nameOf(currentFolderPath ?? "/")}
          onFocusResults={() => resultsRef.current?.focus()}
          onOpenSelected={() => selectedResult && searchActions.open(selectedResult)}
        />
      )}
      <div
        ref={listAreaRef}
        className={styles.listArea}
        data-drop-path={isSearchOpen || isTrashOpen || isDisconnected || failedPath !== null ? undefined : (currentFolderPath ?? undefined)}
      >
        {isTrashOpen ? (
          <TrashView />
        ) : isSearchOpen ? (
          <SearchResults
            ref={resultsRef}
            onOpenMatch={searchActions.open}
            onShowInFolder={searchActions.showInFolder}
            onQuickLook={isQuickLookEnabled ? () => openQuickLook() : undefined}
            onContextMenu={(match, position) =>
              openContextMenu({
                target: { path: match.path, kind: match.kind },
                origin: "search",
                ...position,
              })
            }
            isMatchDimmed={(match) => cutPaths.includes(match.path)}
            renderNameEditor={(match) =>
              isActive && match.path === renamingPath ? (
                <InlineRenameInput initialName={match.name} isDirectory={match.kind === "directory"} />
              ) : null
            }
          />
        ) : isDisconnected && disconnectedPath !== null ? (
          <RemoteDisconnectedView path={disconnectedPath} sessionId={session.id} />
        ) : failedPath !== null && loadError !== null ? (
          <RemoteFolderErrorView path={failedPath} sessionId={session.id} message={loadError.message} />
        ) : (
          <DirectoryList
            onOpenEntry={handleOpenEntry}
            onContextMenu={(entry, position) =>
              openContextMenu({
                target: entry && { path: entry.path, kind: entry.kind },
                origin: "folder",
                ...position,
              })
            }
            isEntryDimmed={(entry) => cutPaths.includes(entry.path)}
            onQuickLook={isQuickLookEnabled ? () => openQuickLook() : undefined}
            renderNameEditor={(entry) =>
              isActive && entry.path === renamingPath ? (
                <InlineRenameInput initialName={entry.name} isDirectory={entry.kind === "directory"} />
              ) : null
            }
          />
        )}
      </div>
      {!isTrashOpen && (isSearchOpen ? <SearchStatusBar /> : <FolderStatusBar />)}
    </section>
  );
}

interface PaneViewProps {
  paneId: string;
}

export function PaneView({ paneId }: PaneViewProps) {
  const isActive = useWorkspace((state) => state.workspace.activePaneId === paneId);
  const session = useWorkspace<BrowsingSession, BrowsingSession | undefined>((state) => {
    const pane = state.workspace.panes.find((candidate) => candidate.id === paneId);
    const tab = pane?.tabs.find((candidate) => candidate.id === pane.activeTabId);
    return tab && state.sessions[tab.sessionId];
  });

  if (!session) return null;
  return (
    <SessionProviders key={session.id} session={session}>
      <PaneContent paneId={paneId} isActive={isActive} session={session} />
    </SessionProviders>
  );
}
