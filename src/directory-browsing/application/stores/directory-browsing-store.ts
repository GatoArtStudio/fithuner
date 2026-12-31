import { createStore, type StoreApi } from "zustand/vanilla";
import type { DirectoryError, DirectoryListing, FileEntry } from "../../domain/entities/file-entry";
import {
  DEFAULT_SORT,
  filterVisibleEntries,
  sortEntries,
  type SortCriteria,
  type SortKey,
} from "../../domain/services/sort-entries";
import { isRemoteLocation } from "../../../shared/locations";
import {
  clear,
  extendTo,
  invert,
  retainListed,
  selectAll,
  selectOne,
  toggle,
  type SelectionState,
} from "../../../shared/selection";
import type { DirectoryGateway } from "../ports/directory-gateway";

export interface DirectoryBrowsingState {
  listing: DirectoryListing | null;
  isLoading: boolean;
  error: DirectoryError | null;
  sort: SortCriteria;
  showHidden: boolean;
  selectedPaths: string[];
  /** Where a range selection starts. Null when there is none. */
  selectionAnchor: string | null;
  /** A folder on a server whose connection is not open. The tab shows it as disconnected, with no listing. */
  disconnectedPath: string | null;
  /** A server folder that could not be listed while no folder is shown, so the tab keeps its place. */
  failedPath: string | null;
  markDisconnected: (path: string) => void;
  openDirectory: (path?: string) => Promise<string | null>;
  refresh: () => Promise<void>;
  reload: () => Promise<void>;
  toggleSort: (key: SortKey) => void;
  toggleShowHidden: () => void;
  setShowHidden: (showHidden: boolean) => void;
  selectOnly: (path: string) => void;
  toggleSelection: (path: string) => void;
  extendSelectionTo: (path: string, orderedPaths: string[], isAdditive: boolean) => void;
  selectAll: (orderedPaths: string[]) => void;
  invertSelection: (orderedPaths: string[]) => void;
  clearSelection: () => void;
}

export type DirectoryBrowsingStore = StoreApi<DirectoryBrowsingState>;

const UNEXPECTED_ERROR: DirectoryError = {
  kind: "unexpected",
  message: "Something went wrong while reading the folder",
};

function toDirectoryError(failure: unknown): DirectoryError {
  if (typeof failure === "object" && failure !== null && "kind" in failure && "message" in failure) {
    return failure as DirectoryError;
  }
  return UNEXPECTED_ERROR;
}

/** Where the tab is: the listed folder, or the server folder it is disconnected from. */
export function selectTabLocation(
  state: Pick<DirectoryBrowsingState, "listing" | "disconnectedPath" | "failedPath">,
): string | null {
  return state.listing?.path ?? state.disconnectedPath ?? state.failedPath;
}

/** The entries the list shows, in the order it shows them. Range selection depends on this order. */
export function selectVisibleEntries(
  state: Pick<DirectoryBrowsingState, "listing" | "sort" | "showHidden">,
): FileEntry[] {
  return sortEntries(filterVisibleEntries(state.listing?.entries ?? [], state.showHidden), state.sort);
}

export function selectHasVisibleEntries(state: Pick<DirectoryBrowsingState, "listing" | "showHidden">): boolean {
  return filterVisibleEntries(state.listing?.entries ?? [], state.showHidden).length > 0;
}

function selectionOf(state: Pick<DirectoryBrowsingState, "selectedPaths" | "selectionAnchor">): SelectionState {
  return { selected: state.selectedPaths, anchor: state.selectionAnchor };
}

export function createDirectoryBrowsingStore(gateway: DirectoryGateway): DirectoryBrowsingStore {
  let latestRequestId = 0;

  return createStore<DirectoryBrowsingState>((set, get) => {
    function updateSelection(transform: (selection: SelectionState) => SelectionState) {
      const current = selectionOf(get());
      const next = transform(current);
      if (next !== current) set({ selectedPaths: next.selected, selectionAnchor: next.anchor });
    }

    function dropHiddenFromSelection() {
      const { listing } = get();
      if (!listing) return;
      const visiblePaths = new Set(filterVisibleEntries(listing.entries, false).map((entry) => entry.path));
      updateSelection((selection) => retainListed(selection, visiblePaths));
    }

    return {
      listing: null,
      isLoading: false,
      error: null,
      sort: DEFAULT_SORT,
      showHidden: false,
      selectedPaths: [],
      selectionAnchor: null,
      disconnectedPath: null,
      failedPath: null,

      markDisconnected: (path) => {
        latestRequestId++;
        set({
          listing: null,
          isLoading: false,
          error: null,
          selectedPaths: [],
          selectionAnchor: null,
          disconnectedPath: path,
          failedPath: null,
        });
      },

      openDirectory: async (path) => {
        const requestId = ++latestRequestId;
        set({ isLoading: true, error: null });

        try {
          const listing = await gateway.listDirectory(path);
          if (requestId !== latestRequestId) return null;
          set({
            listing,
            isLoading: false,
            selectedPaths: [],
            selectionAnchor: null,
            disconnectedPath: null,
            failedPath: null,
          });
          return listing.path;
        } catch (failure) {
          if (requestId !== latestRequestId) return null;
          const error = toDirectoryError(failure);
          if (error.kind === "notConnected" && path !== undefined) {
            set({
              listing: null,
              isLoading: false,
              error: null,
              selectedPaths: [],
              selectionAnchor: null,
              disconnectedPath: path,
              failedPath: null,
            });
            return path;
          }
          const failedPath = path !== undefined && isRemoteLocation(path) ? path : null;
          set({ isLoading: false, error, disconnectedPath: null, failedPath });
          return null;
        }
      },

      refresh: async () => {
        const currentPath = selectTabLocation(get());
        if (currentPath) await get().openDirectory(currentPath);
      },

      reload: async () => {
        const currentPath = get().listing?.path;
        if (!currentPath || get().isLoading) return;
        const requestId = latestRequestId;

        try {
          const listing = await gateway.listDirectory(currentPath);
          if (requestId !== latestRequestId) return;
          const visiblePaths = new Set(filterVisibleEntries(listing.entries, get().showHidden).map((entry) => entry.path));
          const selection = retainListed(selectionOf(get()), visiblePaths);
          set({ listing, error: null, selectedPaths: selection.selected, selectionAnchor: selection.anchor });
        } catch (failure) {
          if (requestId !== latestRequestId) return;
          const error = toDirectoryError(failure);
          if (error.kind === "notConnected") {
            set({
              listing: null,
              error: null,
              selectedPaths: [],
              selectionAnchor: null,
              disconnectedPath: currentPath,
              failedPath: null,
            });
            return;
          }
          set({ error });
        }
      },

      toggleSort: (key) =>
        set(({ sort }) => ({
          sort:
            sort.key === key
              ? { key, direction: sort.direction === "ascending" ? "descending" : "ascending" }
              : { key, direction: "ascending" },
        })),

      toggleShowHidden: () => get().setShowHidden(!get().showHidden),

      setShowHidden: (showHidden) => {
        set({ showHidden });
        if (!showHidden) dropHiddenFromSelection();
      },

      selectOnly: (path) => {
        // A file just renamed to a hidden name, for example: an item nobody sees must not be selected.
        const isInvisible =
          !get().showHidden && get().listing?.entries.some((entry) => entry.path === path && entry.isHidden) === true;
        updateSelection((selection) => (isInvisible ? clear(selection) : selectOne(selection, path)));
      },

      toggleSelection: (path) => updateSelection((selection) => toggle(selection, path)),

      extendSelectionTo: (path, orderedPaths, isAdditive) =>
        updateSelection((selection) => extendTo(selection, orderedPaths, path, isAdditive)),

      selectAll: (orderedPaths) => updateSelection((selection) => selectAll(selection, orderedPaths)),

      invertSelection: (orderedPaths) => updateSelection((selection) => invert(selection, orderedPaths)),

      clearSelection: () => updateSelection((selection) => clear(selection)),
    };
  });
}
