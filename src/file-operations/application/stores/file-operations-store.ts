import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  BatchOutcome,
  EntryReference,
  FileOperationError,
  FileOperationEvent,
  NewEntryKind,
} from "../../domain/entities/file-operation";
import { validateEntryName } from "../../domain/services/validate-entry-name";
import { connectionIdOf, isRemoteLocation, nameOf, parentFoldersOf } from "../../../shared/locations";
import type { FileOperationsGateway } from "../ports/file-operations-gateway";

/** Where a context menu was opened: the folder list, or the results of a search. */
export type ContextMenuOrigin = "folder" | "search";

export interface ContextMenuRequest {
  target: EntryReference | null;
  origin: ContextMenuOrigin;
  x: number;
  y: number;
}

export interface PendingDeletion {
  paths: string[];
  mode: "trash" | "permanent";
  /** The name of the server the paths are on. Server files are only ever deleted permanently. */
  serverName: string | null;
}

export interface FileOperationsState {
  renamingPath: string | null;
  renameError: string | null;
  pendingDeletion: PendingDeletion | null;
  contextMenu: ContextMenuRequest | null;
  openEntry: (path: string) => Promise<void>;
  createEntry: (kind: NewEntryKind) => Promise<void>;
  startRename: (path?: string) => void;
  cancelRename: () => void;
  commitRename: (newName: string) => Promise<void>;
  trashSelected: () => Promise<void>;
  requestPermanentDelete: () => void;
  confirmDeletion: () => Promise<void>;
  cancelDeletion: () => void;
  openContextMenu: (request: ContextMenuRequest) => void;
  closeContextMenu: () => void;
}

export type FileOperationsStore = StoreApi<FileOperationsState>;

export interface FileOperationsDependencies {
  gateway: FileOperationsGateway;
  directory: {
    currentDirectoryPath: () => string | null;
    selectedPaths: () => string[];
    /** The entry F2 renames: the last one picked, which is the cursor. */
    cursorPath: () => string | null;
    /** Reloads what the change touched: the folders listed here, and every local folder. */
    refresh: (touchedFolders: string[]) => Promise<void>;
    selectEntry: (path: string) => void;
  };
  notifyError: (message: string) => void;
  /** Opens a file on a server. It is a copy that the caller downloads first, so it never touches the server file. */
  openServerFile: (path: string) => Promise<void>;
  shouldConfirmTrash?: () => boolean;
  onCompleted?: (event: FileOperationEvent) => void;
  connectionNameOf?: (connectionId: string) => string;
  /** Called with a path whose server answered that it is not connected, so its tabs show as disconnected. */
  onNotConnected?: (path: string) => void;
}

function toFileOperationError(failure: unknown): FileOperationError {
  if (typeof failure === "object" && failure !== null && "kind" in failure && "message" in failure) {
    return failure as FileOperationError;
  }
  return { kind: "unexpected", message: "Something went wrong" };
}

export function createFileOperationsStore({
  gateway,
  directory,
  notifyError,
  openServerFile,
  shouldConfirmTrash = () => false,
  onCompleted,
  connectionNameOf = () => "server",
  onNotConnected = () => undefined,
}: FileOperationsDependencies): FileOperationsStore {
  function reportError(error: FileOperationError, path: string) {
    if (error.kind === "notConnected") onNotConnected(path);
    notifyError(error.message);
  }

  function reportFailures(action: string, outcome: BatchOutcome) {
    const [firstFailure] = outcome.failed;
    if (!firstFailure) return;
    const extraCount = outcome.failed.length - 1;
    const suffix = extraCount > 0 ? ` (and ${extraCount} more)` : "";
    if (firstFailure.error.kind === "notConnected") onNotConnected(firstFailure.path);
    notifyError(`Could not ${action} "${nameOf(firstFailure.path)}": ${firstFailure.error.message}${suffix}`);
  }

  function serverNameOf(paths: string[]): string | null {
    const [firstPath] = paths;
    const connectionId = firstPath === undefined ? null : connectionIdOf(firstPath);
    return connectionId === null ? null : connectionNameOf(connectionId);
  }

  function deletionOf(paths: string[], mode: PendingDeletion["mode"]): PendingDeletion {
    return { paths, mode, serverName: serverNameOf(paths) };
  }

  async function removeEntries(
    action: string,
    paths: string[],
    remove: (paths: string[]) => Promise<BatchOutcome>,
    onRemoved?: (removedPaths: string[]) => void,
  ) {
    try {
      const outcome = await remove(paths);
      reportFailures(action, outcome);
      if (outcome.succeeded.length > 0) onRemoved?.(outcome.succeeded);
    } catch (failure) {
      reportError(toFileOperationError(failure), paths[0] ?? "");
    }
    await directory.refresh(parentFoldersOf(paths));
  }

  const trashEntries = (paths: string[]) =>
    removeEntries("move to trash", paths, gateway.trashEntries, (trashed) =>
      onCompleted?.({ type: "trashed", paths: trashed }),
    );

  const deleteEntriesPermanently = (paths: string[]) =>
    removeEntries("delete", paths, gateway.deleteEntriesPermanently, (deleted) =>
      onCompleted?.({ type: "deleted", paths: deleted }),
    );

  return createStore<FileOperationsState>((set, get) => ({
    renamingPath: null,
    renameError: null,
    pendingDeletion: null,
    contextMenu: null,

    openEntry: async (path) => {
      if (isRemoteLocation(path)) {
        await openServerFile(path);
        return;
      }
      try {
        await gateway.openEntry(path);
      } catch (failure) {
        reportError(toFileOperationError(failure), path);
      }
    },

    createEntry: async (kind) => {
      const parentPath = directory.currentDirectoryPath();
      if (parentPath === null) return;
      try {
        const createdPath = await gateway.createEntry(parentPath, kind);
        onCompleted?.({ type: "created", path: createdPath });
        await directory.refresh([parentPath]);
        directory.selectEntry(createdPath);
        set({ renamingPath: createdPath, renameError: null });
      } catch (failure) {
        reportError(toFileOperationError(failure), parentPath);
      }
    },

    startRename: (path) => {
      const target = path ?? directory.cursorPath();
      if (target) set({ renamingPath: target, renameError: null });
    },

    cancelRename: () => set({ renamingPath: null, renameError: null }),

    commitRename: async (newName) => {
      const path = get().renamingPath;
      if (path === null) return;
      if (newName === nameOf(path)) {
        set({ renamingPath: null, renameError: null });
        return;
      }
      const invalidReason = validateEntryName(newName);
      if (invalidReason) {
        set({ renameError: invalidReason });
        return;
      }

      try {
        const renamedPath = await gateway.renameEntry(path, newName);
        onCompleted?.({ type: "renamed", from: path, to: renamedPath });
        await directory.refresh(parentFoldersOf([path]));
        directory.selectEntry(renamedPath);
        set({ renamingPath: null, renameError: null });
      } catch (failure) {
        const error = toFileOperationError(failure);
        if (error.kind === "alreadyExists" || error.kind === "invalidName") {
          set({ renameError: error.message });
        } else {
          set({ renamingPath: null, renameError: null });
          reportError(error, path);
        }
      }
    },

    trashSelected: async () => {
      const paths = directory.selectedPaths();
      if (paths.length === 0) return;
      // Server files have no trash: they always ask first, whatever the trash setting says.
      if (paths.some(isRemoteLocation)) {
        set({ pendingDeletion: deletionOf(paths, "permanent") });
        return;
      }
      if (shouldConfirmTrash()) {
        set({ pendingDeletion: deletionOf(paths, "trash") });
        return;
      }
      await trashEntries(paths);
    },

    requestPermanentDelete: () => {
      const paths = directory.selectedPaths();
      if (paths.length > 0) set({ pendingDeletion: deletionOf(paths, "permanent") });
    },

    confirmDeletion: async () => {
      const pending = get().pendingDeletion;
      set({ pendingDeletion: null });
      if (!pending) return;
      if (pending.mode === "trash") {
        await trashEntries(pending.paths);
      } else {
        await deleteEntriesPermanently(pending.paths);
      }
    },

    cancelDeletion: () => set({ pendingDeletion: null }),

    openContextMenu: (request) => set({ contextMenu: request }),
    closeContextMenu: () => set({ contextMenu: null }),
  }));
}
