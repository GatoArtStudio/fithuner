import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }),
}));

import { selectActiveSession } from "../workspace";
import { composeApplication } from "./composition-root";

const LOCAL_FOLDER = "/home/ana";
const LOCAL_FILE = `${LOCAL_FOLDER}/local.txt`;
const SERVER_FOLDER = "remote://abc/var/www";
const SERVER_FILE = `${SERVER_FOLDER}/index.html`;
const SERVER_SUBFOLDER = `${SERVER_FOLDER}/assets`;

/** Every command that would read or change files, the clipboard, the transfers, a search or a preview. */
const FILE_COMMANDS = [
  "trash_entries",
  "delete_entries_permanently",
  "rename_entry",
  "create_entry",
  "move_entries",
  "start_transfer",
  "copy_files_to_clipboard",
  "read_clipboard_files",
  "clear_cut_marker",
  "open_entry",
  "start_native_drag",
  "start_search",
  "read_text_preview",
  "summarize_folder",
];

function fileCommandCalls() {
  return invoke.mock.calls.filter(([command]) => FILE_COMMANDS.includes(command as string));
}

function watchCallsWithServerPaths() {
  return invoke.mock.calls.filter(
    ([command, args]) =>
      command === "watch_folders" && (args as { paths: string[] }).paths.some((path) => path.startsWith("remote://")),
  );
}

const SERVER_LISTINGS: Record<string, { path: string; parentPath: string | null; entries: unknown[] }> = {
  [SERVER_FOLDER]: {
    path: SERVER_FOLDER,
    parentPath: "remote://abc/var",
    entries: [
      { name: "assets", path: SERVER_SUBFOLDER, kind: "directory", isSymlink: false, isHidden: false, sizeInBytes: 0, modifiedAtMillis: null },
      { name: "index.html", path: SERVER_FILE, kind: "file", isSymlink: false, isHidden: false, sizeInBytes: 10, modifiedAtMillis: null },
    ],
  },
};

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (command: string, args?: { path?: string; parentPath?: string; paths?: string[] }) => {
    if (command === "list_directory") {
      const path = args?.path ?? LOCAL_FOLDER;
      if (path.startsWith("remote://")) {
        const listing = SERVER_LISTINGS[path];
        if (!listing) throw { kind: "notConnected", message: "Not connected" };
        return listing;
      }
      return {
        path,
        parentPath: "/home",
        entries: [
          { name: "local.txt", path: LOCAL_FILE, kind: "file", isSymlink: false, isHidden: false, sizeInBytes: 1, modifiedAtMillis: null },
        ],
      };
    }
    if (command === "is_trash_view_available") return true;
    if (command === "list_trash") return [];
    if (command === "read_clipboard_files") return { paths: [LOCAL_FILE], intent: "copy" };
    if (command === "trash_entries" || command === "delete_entries_permanently" || command === "move_entries") {
      return { succeeded: [], failed: [] };
    }
    return undefined;
  });
});

async function composeOnServerFolder({ keepCalls = false } = {}) {
  const application = composeApplication();
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("list_directory", expect.anything()));
  const session = selectActiveSession(application.workspaceStore.getState());
  await vi.waitFor(() => expect(session.directoryBrowsingStore.getState().listing).not.toBeNull());
  await session.navigationStore.getState().navigateTo(SERVER_FOLDER);
  expect(session.directoryBrowsingStore.getState().listing?.path).toBe(SERVER_FOLDER);
  session.directoryBrowsingStore.getState().selectOnly(SERVER_FILE);
  if (!keepCalls) invoke.mockClear();
  return { application, session };
}

describe("server tab safety gate", () => {
  it("creates nothing in the server folder", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().createEntry("directory");
    await application.fileOperationsStore.getState().createEntry("file");

    expect(fileCommandCalls()).toEqual([]);
  });

  it("does not rename, trash or delete the selected server file", async () => {
    const { application } = await composeOnServerFolder();
    const operations = application.fileOperationsStore.getState();

    operations.startRename();
    await operations.commitRename("renamed.html");
    await operations.trashSelected();
    operations.requestPermanentDelete();
    await operations.confirmDeletion();

    expect(operations.renamingPath).toBeNull();
    expect(operations.pendingDeletion).toBeNull();
    expect(fileCommandCalls()).toEqual([]);
  });

  it("copies, cuts and pastes nothing on the server", async () => {
    const { application } = await composeOnServerFolder();
    const clipboard = application.fileClipboardStore.getState();

    await clipboard.copySelected();
    await clipboard.cutSelected();
    await clipboard.paste();
    await clipboard.paste(SERVER_FOLDER);

    expect(fileCommandCalls()).toEqual([]);
  });

  it("records nothing in the undo history and undoes nothing on the server", async () => {
    const { application } = await composeOnServerFolder();

    await application.undoStore.getState().undo();
    await application.undoStore.getState().redo();

    expect(application.undoStore.getState().history.undoable).toEqual([]);
    expect(fileCommandCalls()).toEqual([]);
  });

  it("does not open a server file and says so", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().openEntry(SERVER_FILE);

    expect(fileCommandCalls()).toEqual([]);
    expect(application.toastStore.getState().toasts.map((toast) => toast.message)).toContain(
      "Opening files from servers is not available yet",
    );
  });

  it("drops nothing from this computer onto a server folder", async () => {
    const { application } = await composeOnServerFolder();

    application.dragAndDrop.onDrop({ paths: [LOCAL_FILE], targetPath: SERVER_FOLDER, isCopy: true });
    application.dragAndDrop.onDrop({ paths: [LOCAL_FILE], targetPath: SERVER_FOLDER, isCopy: false });

    expect(application.dragAndDrop.canDrop([LOCAL_FILE], SERVER_FOLDER)).toBe(false);
    expect(fileCommandCalls()).toEqual([]);
  });

  it("moves or copies nothing out of the server into a local folder", async () => {
    const { application } = await composeOnServerFolder();

    application.dragAndDrop.onDrop({ paths: [SERVER_FILE], targetPath: LOCAL_FOLDER, isCopy: true });
    application.dragAndDrop.onDrop({ paths: [SERVER_FILE], targetPath: LOCAL_FOLDER, isCopy: false });

    expect(application.dragAndDrop.canDrop([SERVER_FILE], LOCAL_FOLDER)).toBe(false);
    expect(fileCommandCalls()).toEqual([]);
  });

  it("does not drag server files out to other applications", async () => {
    const { application } = await composeOnServerFolder();

    application.dragAndDrop.onLeaveWindow({ paths: [SERVER_FILE], mode: "copy" });

    expect(fileCommandCalls()).toEqual([]);
  });

  it("accepts no drop from another application onto a server folder", async () => {
    const row = document.createElement("div");
    row.setAttribute("data-drop-path", SERVER_SUBFOLDER);
    document.body.appendChild(row);
    const elementFromPoint = vi.fn(() => row);
    Object.defineProperty(document, "elementFromPoint", { value: elementFromPoint, configurable: true });
    try {
      const { application } = await composeOnServerFolder();

      application.fileTransferStore
        .getState()
        .handleExternalDrag({ type: "drop", paths: ["/tmp/outside.txt"], position: { x: 1, y: 1 } });

      expect(application.fileTransferStore.getState().externalDropTarget).toBeNull();
      expect(fileCommandCalls()).toEqual([]);
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
      row.remove();
    }
  });

  it("starts no search on a server folder", async () => {
    const { session } = await composeOnServerFolder();

    session.searchStore.getState().open("index");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fileCommandCalls()).toEqual([]);
  });

  it("never sends a server path to folder watching", async () => {
    await composeOnServerFolder({ keepCalls: true });

    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("watch_folders", { paths: [LOCAL_FOLDER] }),
    );
    expect(watchCallsWithServerPaths()).toEqual([]);
  });

  it("offers no file command in the palette on a server folder", async () => {
    const { application } = await composeOnServerFolder();
    application.commandPaletteStore.getState().setQuery("");
    const offeredIds = application.commandPaletteStore.getState().results.map((result) => result.item.id);

    for (const forbidden of ["new-folder", "new-file", "rename", "trash", "delete", "copy", "cut", "paste", "quick-look", "search"]) {
      expect(offeredIds).not.toContain(`command:${forbidden}`);
    }
    expect(offeredIds).toContain("command:refresh");
    expect(fileCommandCalls()).toEqual([]);
  });

  it("keeps the local folder working after the server tab is left", async () => {
    const { application } = await composeOnServerFolder();
    const session = selectActiveSession(application.workspaceStore.getState());
    await session.navigationStore.getState().navigateTo(LOCAL_FOLDER);
    invoke.mockClear();

    await application.fileOperationsStore.getState().createEntry("directory");

    expect(invoke).toHaveBeenCalledWith("create_entry", expect.anything());
  });
});
