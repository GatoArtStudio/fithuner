import { createStore, type StoreApi } from "zustand/vanilla";
import type { DirectoryError, DirectoryListing } from "../../domain/entities/file-entry";
import { DEFAULT_SORT, type SortCriteria, type SortKey } from "../../domain/services/sort-entries";
import { isRemoteLocation } from "../../../shared/locations";
import type { DirectoryGateway } from "../ports/directory-gateway";

export interface DirectoryBrowsingState {
  listing: DirectoryListing | null;
  isLoading: boolean;
  error: DirectoryError | null;
  sort: SortCriteria;
  showHidden: boolean;
  selectedPaths: string[];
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

export function createDirectoryBrowsingStore(gateway: DirectoryGateway): DirectoryBrowsingStore {
  let latestRequestId = 0;

  return createStore<DirectoryBrowsingState>((set, get) => ({
    listing: null,
    isLoading: false,
    error: null,
    sort: DEFAULT_SORT,
    showHidden: false,
    selectedPaths: [],
    disconnectedPath: null,
    failedPath: null,

    markDisconnected: (path) => {
      latestRequestId++;
      set({ listing: null, isLoading: false, error: null, selectedPaths: [], disconnectedPath: path, failedPath: null });
    },

    openDirectory: async (path) => {
      const requestId = ++latestRequestId;
      set({ isLoading: true, error: null });

      try {
        const listing = await gateway.listDirectory(path);
        if (requestId !== latestRequestId) return null;
        set({ listing, isLoading: false, selectedPaths: [], disconnectedPath: null, failedPath: null });
        return listing.path;
      } catch (failure) {
        if (requestId !== latestRequestId) return null;
        const error = toDirectoryError(failure);
        if (error.kind === "notConnected" && path !== undefined) {
          set({ listing: null, isLoading: false, error: null, selectedPaths: [], disconnectedPath: path, failedPath: null });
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
        const existingPaths = new Set(listing.entries.map((entry) => entry.path));
        set(({ selectedPaths }) => ({
          listing,
          error: null,
          selectedPaths: selectedPaths.filter((path) => existingPaths.has(path)),
        }));
      } catch (failure) {
        if (requestId !== latestRequestId) return;
        const error = toDirectoryError(failure);
        if (error.kind === "notConnected") {
          set({ listing: null, error: null, selectedPaths: [], disconnectedPath: currentPath, failedPath: null });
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

    toggleShowHidden: () => set(({ showHidden }) => ({ showHidden: !showHidden })),

    setShowHidden: (showHidden) => set({ showHidden }),

    selectOnly: (path) => set({ selectedPaths: [path] }),

    toggleSelection: (path) =>
      set(({ selectedPaths }) => ({
        selectedPaths: selectedPaths.includes(path)
          ? selectedPaths.filter((selectedPath) => selectedPath !== path)
          : [...selectedPaths, path],
      })),

    clearSelection: () => set({ selectedPaths: [] }),
  }));
}
