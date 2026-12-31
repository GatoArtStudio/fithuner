import { describe, expect, it, vi } from "vitest";
import type { BatchOutcome } from "../../domain/entities/file-operation";
import type { FileOperationsGateway } from "../ports/file-operations-gateway";
import { withoutServerTrash } from "../without-server-trash";
import { createFileOperationsStore } from "./file-operations-store";
import type { FileOperationEvent } from "../../domain/entities/file-operation";

const SERVER_FILE = "remote://abc/var/www/index.html";
const LOCAL_FILE = "/home/ana/notes.txt";
const OK: BatchOutcome = { succeeded: [], failed: [] };

function setup({
  selected,
  shouldConfirmTrash = false,
  onCompleted,
}: {
  selected: string[];
  shouldConfirmTrash?: boolean;
  onCompleted?: (event: FileOperationEvent) => void;
}) {
  const gateway: FileOperationsGateway = {
    openEntry: vi.fn(async () => undefined),
    createEntry: vi.fn(async () => "/home/ana/New folder"),
    renameEntry: vi.fn(async (_path: string, name: string) => `/home/ana/${name}`),
    trashEntries: vi.fn(async (paths: string[]) => ({ succeeded: paths, failed: [] })),
    deleteEntriesPermanently: vi.fn(async (paths: string[]) => ({ succeeded: paths, failed: [] })),
    moveEntries: vi.fn(async () => OK),
    restoreEntries: vi.fn(async () => OK),
    prepareOpeningFolder: vi.fn(async () => "/tmp/fithuner-open/one"),
    openDownloadedCopy: vi.fn(async () => undefined),
  };
  const refresh = vi.fn<(touchedFolders: string[]) => Promise<void>>(async () => undefined);
  const store = createFileOperationsStore({
    gateway: withoutServerTrash(gateway),
    directory: {
      currentDirectoryPath: () => "remote://abc/var/www",
      selectedPaths: () => selected,
      cursorPath: () => selected[selected.length - 1] ?? null,
      refresh,
      selectEntry: vi.fn(),
    },
    notifyError: vi.fn(),
    openServerFile: vi.fn(async () => undefined),
    shouldConfirmTrash: () => shouldConfirmTrash,
    onCompleted,
    connectionNameOf: (connectionId) => (connectionId === "abc" ? "Production" : "Unknown"),
  });
  return { store, gateway, refresh };
}

describe("deleting server files", () => {
  it("asks before a permanent delete from the server, with the server name", async () => {
    const { store, gateway } = setup({ selected: [SERVER_FILE] });

    store.getState().requestPermanentDelete();

    expect(store.getState().pendingDeletion).toEqual({
      paths: [SERVER_FILE],
      mode: "permanent",
      serverName: "Production",
    });
    expect(gateway.deleteEntriesPermanently).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "asks for Delete on a server file even when the trash confirmation is off (confirm setting %s)",
    async (shouldConfirmTrash) => {
      const { store, gateway } = setup({ selected: [SERVER_FILE], shouldConfirmTrash });

      await store.getState().trashSelected();

      expect(store.getState().pendingDeletion).toMatchObject({ mode: "permanent", serverName: "Production" });
      expect(gateway.trashEntries).not.toHaveBeenCalled();
    },
  );

  it("deletes the server file permanently once confirmed", async () => {
    const { store, gateway, refresh } = setup({ selected: [SERVER_FILE] });
    await store.getState().trashSelected();

    await store.getState().confirmDeletion();

    expect(gateway.deleteEntriesPermanently).toHaveBeenCalledWith([SERVER_FILE]);
    expect(gateway.trashEntries).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenLastCalledWith(["remote://abc/var/www"]);
  });

  it("never sends a server path to the trash, even when a trash deletion was asked for", async () => {
    const { store, gateway } = setup({ selected: [SERVER_FILE] });

    store.setState({ pendingDeletion: { paths: [SERVER_FILE], mode: "trash", serverName: null } });
    await store.getState().confirmDeletion();

    expect(gateway.trashEntries).not.toHaveBeenCalled();
    expect(store.getState().pendingDeletion).toBeNull();
  });

  it("keeps local files on the trash setting", async () => {
    const { store, gateway } = setup({ selected: [LOCAL_FILE], shouldConfirmTrash: true });

    await store.getState().trashSelected();

    expect(store.getState().pendingDeletion).toEqual({ paths: [LOCAL_FILE], mode: "trash", serverName: null });
    await store.getState().confirmDeletion();
    expect(gateway.trashEntries).toHaveBeenCalledWith([LOCAL_FILE]);
  });
});

describe("changes on a server", () => {
  it("creates a folder and reloads the server folder it went into", async () => {
    const { store, refresh } = setup({ selected: [] });

    await store.getState().createEntry("directory");

    expect(refresh).toHaveBeenCalledWith(["remote://abc/var/www"]);
  });

  it("renames a server file and reloads its folder", async () => {
    const { store, refresh } = setup({ selected: [SERVER_FILE] });
    store.getState().startRename(SERVER_FILE);

    await store.getState().commitRename("renamed.html");

    expect(refresh).toHaveBeenCalledWith(["remote://abc/var/www"]);
  });
});

describe("renaming and permanent deletion", () => {
  it("renames the cursor when no path is given", async () => {
    const { store } = setup({ selected: [SERVER_FILE, `${SERVER_FILE}2`] });

    store.getState().startRename();

    expect(store.getState().renamingPath).toBe(`${SERVER_FILE}2`);
  });

  it("reports a permanent deletion as a deleted event", async () => {
    const onCompleted = vi.fn();
    const { store } = setup({ selected: [SERVER_FILE], onCompleted });

    store.getState().requestPermanentDelete();
    await store.getState().confirmDeletion();

    expect(onCompleted).toHaveBeenCalledWith({ type: "deleted", paths: [SERVER_FILE] });
  });
});
