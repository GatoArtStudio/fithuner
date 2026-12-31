import { expandHome, isPathLike, type PaletteItem } from "../command-palette";
import type { FileClipboardStore } from "../file-clipboard";
import type { FileOperationsStore } from "../file-operations";
import { isRemoteLocation, isRemoteLocationOrNull, nameOf } from "../shared/locations";
import {
  selectHasVisibleEntries,
  selectTabLocation,
  selectVisibleEntries,
  type DirectoryBrowsingStore,
} from "../directory-browsing";
import type { PreviewStore } from "../file-preview";
import {
  isPinned,
  pinnedFolderLabel,
  selectCanGoBack,
  selectCanGoForward,
  type PlacesStore,
} from "../navigation";
import type { SettingsStore } from "../settings";
import type { TrashStore } from "../trash-bin";
import type { UpdatesStore } from "../app-updates";
import type { FileTransferStore } from "../file-transfer";
import type { WorkspaceStore } from "../workspace";
import { selectRedoLabel, selectUndoLabel, type UndoStore } from "../undo-history";
import type { BrowsingSession } from "./browsing-session";
import { pinFolderInSettings, unpinFolderInSettings } from "./pinned-folders-actions";
import { command } from "./palette-command";
import { buildWorkspaceCommands } from "./palette-workspace-commands";

export type PaletteSession = Pick<
  BrowsingSession,
  "directoryBrowsingStore" | "navigationStore" | "searchStore" | "trashViewStore"
>;

export interface PaletteStores {
  activeSession: () => PaletteSession;
  /** The full path as a person reads it, such as "Production/var/www" for a server folder. */
  describePath?: (location: string) => string;
  notify: (message: string) => void;
  placesStore: PlacesStore;
  fileOperationsStore: FileOperationsStore;
  fileClipboardStore: FileClipboardStore;
  settingsStore: SettingsStore;
  previewStore: PreviewStore;
  updatesStore: UpdatesStore;
  workspaceStore: WorkspaceStore<BrowsingSession>;
  fileTransferStore: FileTransferStore;
  undoStore: UndoStore;
  trashStore: TrashStore;
  openTrash: () => void;
}

const RECENT_FOLDERS_LIMIT = 10;

function runOnVisiblePaths(store: DirectoryBrowsingStore, action: "selectAll" | "invertSelection") {
  const state = store.getState();
  state[action](selectVisibleEntries(state).map((entry) => entry.path));
}

function buildPinCommand(stores: PaletteStores, folderPath: string | undefined, pinnedFolders: string[]): PaletteItem | null {
  if (folderPath === undefined) return null;
  const pinned = isPinned(pinnedFolders, folderPath);
  return command(
    pinned ? "unpin-folder" : "pin-folder",
    pinned ? "Unpin this folder from the sidebar" : "Pin this folder to the sidebar",
    () => (pinned ? unpinFolderInSettings(stores, folderPath) : pinFolderInSettings(stores, folderPath)),
    { keywords: ["favorite", "bookmark", "sidebar"] },
  );
}

function buildCommands(stores: PaletteStores): PaletteItem[] {
  const session = stores.activeSession();
  const directory = session.directoryBrowsingStore.getState();
  const navigation = session.navigationStore.getState();
  const settings = stores.settingsStore.getState();
  const preview = settings.settings.preview;
  const isSearchOpen = session.searchStore.getState().isOpen;
  const isTrashOpen = session.trashViewStore.getState().isOpen;
  const isFolderActive = !isSearchOpen && !isTrashOpen;
  /** Server folders have no trash and no preview or search, but files on them can be changed like any others. */
  const isServerShown = isRemoteLocationOrNull(selectTabLocation(directory));
  const canChangeFiles = isFolderActive;
  const canSelectItems = canChangeFiles && selectHasVisibleEntries(directory);
  /** While a search is open, the file commands act on the results, never on the folder underneath. */
  const selectedCount = isTrashOpen ? 0 : isSearchOpen ? session.searchStore.getState().selectedPaths.length : directory.selectedPaths.length;
  const hasSelection = selectedCount > 0;
  const { fileOperationsStore, fileClipboardStore, undoStore, trashStore } = stores;
  const trashEntries = trashStore.getState().entries;
  const isTrashListUnavailable = trashStore.getState().status === "error";
  const pinnedFolders = settings.settings.sidebar.pinnedFolders;
  const undoLabel = selectUndoLabel(undoStore.getState());
  const redoLabel = selectRedoLabel(undoStore.getState());

  const commands = [
    command("new-folder", "New folder", () => void fileOperationsStore.getState().createEntry("directory"), {
      shortcut: "Ctrl+Shift+N",
      keywords: ["create", "directory", "mkdir"],
      isAvailable: canChangeFiles,
    }),
    command("new-file", "New file", () => void fileOperationsStore.getState().createEntry("file"), {
      shortcut: "Ctrl+Alt+N",
      keywords: ["create", "touch"],
      isAvailable: canChangeFiles,
    }),
    command("rename", "Rename", () => fileOperationsStore.getState().startRename(), {
      shortcut: "F2",
      isAvailable: hasSelection,
    }),
    command("trash", "Move to trash", () => void fileOperationsStore.getState().trashSelected(), {
      shortcut: "Delete",
      keywords: ["delete", "remove", "bin"],
      isAvailable: hasSelection && !isServerShown,
    }),
    command("delete", "Delete permanently", () => fileOperationsStore.getState().requestPermanentDelete(), {
      shortcut: "Shift+Delete",
      keywords: ["remove", "erase"],
      isAvailable: hasSelection,
    }),
    command("copy", "Copy", () => void fileClipboardStore.getState().copySelected(), {
      shortcut: "Ctrl+C",
      isAvailable: hasSelection,
    }),
    command("cut", "Cut", () => void fileClipboardStore.getState().cutSelected(), {
      shortcut: "Ctrl+X",
      keywords: ["move"],
      isAvailable: hasSelection,
    }),
    command("paste", "Paste", () => void fileClipboardStore.getState().paste(), {
      shortcut: "Ctrl+V",
      isAvailable: canChangeFiles,
    }),
    command("undo", `Undo ${undoLabel}`, () => void undoStore.getState().undo(), {
      shortcut: "Ctrl+Z",
      isAvailable: undoLabel !== null && !isTrashOpen,
    }),
    command("redo", `Redo ${redoLabel}`, () => void undoStore.getState().redo(), {
      shortcut: "Ctrl+Shift+Z",
      isAvailable: redoLabel !== null && !isTrashOpen,
    }),
    command("refresh", "Refresh", () => void directory.refresh(), {
      shortcut: "F5",
      keywords: ["reload"],
      isAvailable: !isTrashOpen,
    }),
    command("back", "Go back", () => void navigation.goBack(), {
      shortcut: "Alt+←",
      isAvailable: selectCanGoBack(navigation),
    }),
    command("forward", "Go forward", () => void navigation.goForward(), {
      shortcut: "Alt+→",
      isAvailable: selectCanGoForward(navigation),
    }),
    command(
      "up",
      "Go to parent folder",
      () => void navigation.navigateTo(directory.listing?.parentPath ?? undefined),
      { shortcut: "Alt+↑", keywords: ["up", "parent"], isAvailable: Boolean(directory.listing?.parentPath) },
    ),
    command(
      "hidden",
      directory.showHidden ? "Hide hidden files" : "Show hidden files",
      () => directory.toggleShowHidden(),
      { shortcut: "Ctrl+H", keywords: ["dotfiles", "toggle"], isAvailable: !isTrashOpen },
    ),
    command("select-all", "Select all", () => runOnVisiblePaths(session.directoryBrowsingStore, "selectAll"), {
      shortcut: "Ctrl+A",
      keywords: ["everything"],
      isAvailable: canSelectItems,
    }),
    command(
      "invert-selection",
      "Invert selection",
      () => runOnVisiblePaths(session.directoryBrowsingStore, "invertSelection"),
      { shortcut: "Ctrl+Shift+A", keywords: ["flip", "toggle"], isAvailable: canSelectItems },
    ),
    command(
      "preview-panel",
      "Toggle preview panel",
      () => void settings.update({ preview: { showPanel: !preview.showPanel } }),
      { shortcut: "Alt+P", keywords: ["show", "hide"], isAvailable: preview.panelEnabled },
    ),
    command("quick-look", "Quick Look", () => stores.previewStore.getState().openQuickLook(), {
      shortcut: "Space",
      keywords: ["preview"],
      isAvailable:
        preview.panelEnabled && preview.quickLookEnabled && directory.selectedPaths.length === 1 && canChangeFiles,
    }),
    command("sort-name", "Sort by name", () => directory.toggleSort("name"), { keywords: ["order"], isAvailable: isFolderActive }),
    command("sort-size", "Sort by size", () => directory.toggleSort("size"), { keywords: ["order"], isAvailable: isFolderActive }),
    command("sort-modified", "Sort by modified date", () => directory.toggleSort("modified"), {
      keywords: ["order", "date"],
      isAvailable: isFolderActive,
    }),
    command("sort-type", "Sort by type", () => directory.toggleSort("type"), { keywords: ["order"], isAvailable: isFolderActive }),
    command("search", "Search in this folder", () => session.searchStore.getState().open(), {
      shortcut: "Ctrl+F",
      keywords: ["find"],
      isAvailable: !isTrashOpen && !isServerShown,
    }),
    command("edit-path", "Edit path", () => session.navigationStore.getState().startEditingPath(), {
      shortcut: "Ctrl+L",
      keywords: ["address", "location", "go to"],
    }),
    command("open-trash", "Open trash", () => stores.openTrash(), {
      keywords: ["bin", "recycle", "deleted", "restore"],
    }),
    command("empty-trash", "Empty trash", () => trashStore.getState().requestEmpty(), {
      keywords: ["bin", "purge", "delete"],
      isAvailable: isTrashOpen && !isTrashListUnavailable && trashEntries.length > 0,
    }),
    buildPinCommand(stores, isTrashOpen ? undefined : (selectTabLocation(directory) ?? undefined), pinnedFolders),
    command("settings", "Open settings", () => settings.openSettings(), { shortcut: "Ctrl+,", keywords: ["preferences", "options"] }),
    command(
      "updates",
      "Check for updates",
      () => {
        settings.openSettings("updates");
        void stores.updatesStore.getState().checkNow();
      },
      { keywords: ["upgrade", "version"] },
    ),
  ];

  return [...commands, ...buildWorkspaceCommands(stores)].filter((item): item is PaletteItem => item !== null);
}

function buildPlaces(stores: PaletteStores): PaletteItem[] {
  const describe = stores.describePath ?? ((location: string) => location);
  const session = stores.activeSession();
  const { history } = session.navigationStore.getState();
  const { places } = stores.placesStore.getState();
  const pinnedFolders = stores.settingsStore.getState().settings.sidebar.pinnedFolders;
  const navigateTo = (path: string) => () => void session.navigationStore.getState().navigateTo(path);
  const currentPath = selectTabLocation(session.directoryBrowsingStore.getState());
  const placePaths = new Set(places.map((place) => place.path));

  const placeItems: PaletteItem[] = places.map((place) => ({
    id: `place:${place.path}`,
    title: `Go to ${place.label}`,
    subtitle: describe(place.path),
    group: "places",
    keywords: [place.label, place.path],
    run: navigateTo(place.path),
  }));

  const pinnedItems: PaletteItem[] = pinnedFolders
    .filter((path) => !placePaths.has(path))
    .map((path) => ({
      id: `pinned:${path}`,
      title: `Go to ${pinnedFolderLabel(path)}`,
      subtitle: describe(path),
      group: "places",
      keywords: [path],
      run: navigateTo(path),
    }));

  const knownPaths = new Set([...placePaths, ...pinnedFolders, currentPath]);
  const recentPaths = [...new Set([...history.paths].reverse())]
    .filter((path) => !knownPaths.has(path))
    .slice(0, RECENT_FOLDERS_LIMIT);
  const recentItems: PaletteItem[] = recentPaths.map((path) => ({
    id: `recent:${path}`,
    title: `Go to ${isRemoteLocation(path) ? describe(path) : nameOf(path) || path}`,
    subtitle: `Recent: ${describe(path)}`,
    group: "places",
    keywords: [path],
    run: navigateTo(path),
  }));

  return [...placeItems, ...pinnedItems, ...recentItems];
}

function buildTypedTextItems(stores: PaletteStores, query: string): PaletteItem[] {
  const text = query.trim();
  if (text === "") return [];
  const session = stores.activeSession();
  const activeDirectory = session.directoryBrowsingStore.getState();

  if (isPathLike(text)) {
    const homePath = stores.placesStore.getState().places.find((place) => place.kind === "home")?.path ?? null;
    const path = expandHome(text, homePath);
    return [
      {
        id: "go-to-path",
        title: `Go to ${path}`,
        subtitle: "Open this folder",
        group: "go-to-path",
        alwaysVisible: true,
        run: () => void session.navigationStore.getState().navigateTo(path),
      },
    ];
  }

  if (isRemoteLocationOrNull(selectTabLocation(activeDirectory))) return [];
  const folderName = nameOf(activeDirectory.listing?.path ?? "/") || "this folder";
  return [
    {
      id: "search-for-text",
      title: `Search for “${text}” in ${folderName}`,
      group: "search",
      alwaysVisible: true,
      run: () => session.searchStore.getState().open(text),
    },
  ];
}

export function buildPaletteItems(stores: PaletteStores, query: string): PaletteItem[] {
  return [...buildTypedTextItems(stores, query), ...buildCommands(stores), ...buildPlaces(stores)];
}
