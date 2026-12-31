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
const TRANSFER_ID = "transfer-1";
const OPENING_FOLDER = "/home/ana/.cache/fithuner-open/3f2a";

/** Commands that reach the backend for a change, a transfer or the system clipboard. */
const CHANGE_COMMANDS = [
  "create_entry",
  "rename_entry",
  "trash_entries",
  "delete_entries_permanently",
  "move_entries",
  "start_transfer",
  "copy_files_to_clipboard",
  "clear_cut_marker",
  "start_native_drag",
  "open_entry",
  "start_search",
  "read_text_preview",
];

function callsTo(...commands: string[]) {
  return invoke.mock.calls.filter(([command]) => commands.includes(command as string));
}

function startedTransfers() {
  return callsTo("start_transfer").map(([, args]) => (args as { request: unknown }).request);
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

const LOCAL_LISTING = {
  path: LOCAL_FOLDER,
  parentPath: "/home",
  entries: [
    { name: "local.txt", path: LOCAL_FILE, kind: "file", isSymlink: false, isHidden: false, sizeInBytes: 1, modifiedAtMillis: null },
  ],
};

const NOTHING_DONE = { succeeded: [], failed: [] };

let systemClipboard: { paths: string[]; intent: "copy" | "cut" } = { paths: [LOCAL_FILE], intent: "copy" };

beforeEach(() => {
  systemClipboard = { paths: [LOCAL_FILE], intent: "copy" };
  invoke.mockReset();
  invoke.mockImplementation(async (command: string, args?: { path?: string; parentPath?: string; paths?: string[] }) => {
    if (command === "take_open_requests") return [];
    if (command === "list_directory") {
      const path = args?.path ?? LOCAL_FOLDER;
      if (path.startsWith("remote://")) {
        const listing = SERVER_LISTINGS[path];
        if (!listing) throw { kind: "notConnected", message: "Not connected" };
        return listing;
      }
      return { ...LOCAL_LISTING, path };
    }
    if (command === "create_entry") return `${args?.parentPath}/New folder`;
    if (command === "rename_entry") return `${SERVER_FOLDER}/renamed.html`;
    if (command === "start_transfer") return TRANSFER_ID;
    if (command === "prepare_opening_folder") return OPENING_FOLDER;
    if (command === "read_clipboard_files") return systemClipboard;
    if (command === "is_trash_view_available") return true;
    if (command === "list_trash") return [];
    if (command === "trash_entries" || command === "delete_entries_permanently" || command === "move_entries") {
      return NOTHING_DONE;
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
  return { application, session, directory: session.directoryBrowsingStore };
}

describe("server folders: changes that now work", () => {
  it("creates a folder in the server folder", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().createEntry("directory");

    expect(invoke).toHaveBeenCalledWith("create_entry", { parentPath: SERVER_FOLDER, kind: "directory" });
  });

  it("renames a server file, and deletes one permanently after confirmation", async () => {
    const { application } = await composeOnServerFolder();
    const operations = application.fileOperationsStore.getState();

    operations.startRename(SERVER_FILE);
    await operations.commitRename("renamed.html");
    operations.requestPermanentDelete();
    await operations.confirmDeletion();

    expect(invoke).toHaveBeenCalledWith("rename_entry", { path: SERVER_FILE, newName: "renamed.html" });
    expect(invoke).toHaveBeenCalledWith("delete_entries_permanently", { paths: [`${SERVER_FOLDER}/renamed.html`] });
  });

  it("pastes server files into a local folder as a copy, and into a server folder as a move when cut", async () => {
    const { application } = await composeOnServerFolder();
    const clipboard = application.fileClipboardStore.getState();

    await clipboard.copySelected();
    await clipboard.paste(LOCAL_FOLDER);
    await clipboard.cutSelected();
    await clipboard.paste(SERVER_SUBFOLDER);

    expect(startedTransfers()).toEqual([
      { sources: [SERVER_FILE], destinationDirectory: LOCAL_FOLDER, mode: "copy" },
      { sources: [SERVER_FILE], destinationDirectory: SERVER_SUBFOLDER, mode: "move" },
    ]);
  });

  it("dims cut server files like local ones", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileClipboardStore.getState().cutSelected();

    expect(application.fileClipboardStore.getState().cutPaths).toEqual([SERVER_FILE]);
  });

  it("drops files from this computer onto a server folder as a copy, and moves them with Shift", async () => {
    const { application } = await composeOnServerFolder();
    const { dragAndDrop } = application;

    expect(dragAndDrop.canDrop([LOCAL_FILE], SERVER_FOLDER)).toBe(true);
    expect(dragAndDrop.modeFor([LOCAL_FILE], SERVER_FOLDER, { copyKey: false, moveKey: false })).toBe("copy");
    dragAndDrop.onDrop({ paths: [LOCAL_FILE], targetPath: SERVER_FOLDER, mode: "copy" });
    dragAndDrop.onDrop({ paths: [LOCAL_FILE], targetPath: SERVER_FOLDER, mode: "move" });

    expect(startedTransfers()).toEqual([
      { sources: [LOCAL_FILE], destinationDirectory: SERVER_FOLDER, mode: "copy" },
      { sources: [LOCAL_FILE], destinationDirectory: SERVER_FOLDER, mode: "move" },
    ]);
  });

  it("copies server files to the disk by default and moves them inside the server", async () => {
    const { application } = await composeOnServerFolder();
    const { dragAndDrop } = application;

    expect(dragAndDrop.modeFor([SERVER_FILE], LOCAL_FOLDER, { copyKey: false, moveKey: false })).toBe("copy");
    expect(dragAndDrop.modeFor([SERVER_FILE], SERVER_SUBFOLDER, { copyKey: false, moveKey: false })).toBe("move");
  });

  it("accepts a drop from another application onto a connected server folder as a copy", async () => {
    const row = document.createElement("div");
    row.setAttribute("data-drop-path", SERVER_SUBFOLDER);
    document.body.appendChild(row);
    Object.defineProperty(document, "elementFromPoint", { value: vi.fn(() => row), configurable: true });
    try {
      const { application } = await composeOnServerFolder();

      application.fileTransferStore
        .getState()
        .handleExternalDrag({ type: "drop", paths: ["/tmp/outside.txt"], position: { x: 1, y: 1 } });

      expect(startedTransfers()).toEqual([
        { sources: ["/tmp/outside.txt"], destinationDirectory: SERVER_SUBFOLDER, mode: "copy" },
      ]);
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
      row.remove();
    }
  });

  it("reloads the server folder when a transfer ends, even partly failed or cancelled, and keeps the selection", async () => {
    const { application, directory } = await composeOnServerFolder();
    await application.fileTransferStore
      .getState()
      .startTransfer({ sources: [LOCAL_FILE], destinationDirectory: SERVER_FOLDER, mode: "copy" });
    invoke.mockClear();

    application.fileTransferStore.getState().handleEvent({
      type: "finished",
      finished: {
        transferId: TRANSFER_ID,
        transferredFiles: 0,
        skipped: [],
        failed: [{ path: LOCAL_FILE, message: "Disk full", kind: "unexpected" }],
        cancelled: true,
        transferred: [],
        errorKind: null,
        error: null,
      },
    });

    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("list_directory", { path: SERVER_FOLDER }));
    expect(directory.getState().selectedPaths).toEqual([SERVER_FILE]);
  });

  it("reloads the server folder after a server change and keeps the selection", async () => {
    const { application, directory } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().createEntry("file");

    expect(invoke).toHaveBeenCalledWith("list_directory", { path: SERVER_FOLDER });
    expect(directory.getState().listing?.path).toBe(SERVER_FOLDER);
  });
});

describe("server folders: the system clipboard", () => {
  it("never writes server files to the system clipboard", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileClipboardStore.getState().copySelected();
    await application.fileClipboardStore.getState().cutSelected();

    expect(callsTo("copy_files_to_clipboard", "clear_cut_marker")).toEqual([]);
  });

  it("does not paste the stale local files of the system clipboard instead of the server files", async () => {
    const { application } = await composeOnServerFolder();
    await application.fileClipboardStore.getState().copySelected();

    await application.fileClipboardStore.getState().paste(LOCAL_FOLDER);

    expect(startedTransfers()).toEqual([{ sources: [SERVER_FILE], destinationDirectory: LOCAL_FOLDER, mode: "copy" }]);
  });

  it("lets files copied in another application after the server copy win", async () => {
    const { application } = await composeOnServerFolder();
    await application.fileClipboardStore.getState().copySelected();
    systemClipboard = { paths: ["/home/ana/photo.png"], intent: "copy" };

    await application.fileClipboardStore.getState().paste(LOCAL_FOLDER);

    expect(startedTransfers()).toEqual([
      { sources: ["/home/ana/photo.png"], destinationDirectory: LOCAL_FOLDER, mode: "copy" },
    ]);
  });
});

describe("server folders: undo", () => {
  it("records no server operation in the undo history, and local undo still works", async () => {
    const { application } = await composeOnServerFolder();
    await application.fileOperationsStore.getState().createEntry("file");
    expect(application.undoStore.getState().history.undoable).toEqual([]);

    await application.undoStore.getState().undo();
    expect(callsTo("trash_entries")).toEqual([]);

    const session = selectActiveSession(application.workspaceStore.getState());
    await session.navigationStore.getState().navigateTo(LOCAL_FOLDER);
    invoke.mockClear();
    await application.fileOperationsStore.getState().createEntry("file");
    expect(application.undoStore.getState().history.undoable).toHaveLength(1);

    await application.undoStore.getState().undo();
    expect(invoke).toHaveBeenCalledWith("trash_entries", { paths: [`${LOCAL_FOLDER}/New folder`] });
  });

  it("does not record a transfer to or from a server", async () => {
    const { application } = await composeOnServerFolder();
    const transfers = application.fileTransferStore.getState();
    await transfers.startTransfer({ sources: [LOCAL_FILE], destinationDirectory: SERVER_FOLDER, mode: "move" });

    transfers.handleEvent({
      type: "finished",
      finished: {
        transferId: TRANSFER_ID,
        transferredFiles: 1,
        skipped: [],
        failed: [],
        cancelled: false,
        transferred: [{ from: LOCAL_FILE, to: `${SERVER_FOLDER}/local.txt` }],
        errorKind: null,
        error: null,
      },
    });

    expect(application.undoStore.getState().history.undoable).toEqual([]);
  });
});

describe("server folders: what stays blocked", () => {
  it("never sends a server file to the trash, and asks for a permanent delete instead", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().trashSelected();

    expect(application.fileOperationsStore.getState().pendingDeletion).toEqual({
      paths: [SERVER_FILE],
      mode: "permanent",
      serverName: "Unknown server",
    });
    expect(callsTo("trash_entries")).toEqual([]);
  });

  it("asks before a server delete even when the trash confirmation setting is off", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().trashSelected();
    await application.fileOperationsStore.getState().confirmDeletion();

    expect(callsTo("trash_entries")).toEqual([]);
    expect(callsTo("delete_entries_permanently")).toEqual([
      ["delete_entries_permanently", { paths: [SERVER_FILE] }],
    ]);
  });

  it("refuses to open a program from a server, before anything is downloaded", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().openEntry(`${SERVER_FOLDER}/setup.exe`);

    expect(callsTo("prepare_opening_folder", "start_transfer", "open_entry")).toEqual([]);
    expect(application.toastStore.getState().toasts.map((toast) => toast.message)).toContain(
      "Programs from a server are not opened. Copy the file to this computer first",
    );
  });

  it("opens a copy of a server file, downloaded to a private folder, without undo or a Copied message", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().openEntry(SERVER_FILE);

    expect(startedTransfers()).toEqual([{ sources: [SERVER_FILE], destinationDirectory: OPENING_FOLDER, mode: "copy" }]);
    application.fileTransferStore.getState().handleEvent({
      type: "finished",
      finished: {
        transferId: TRANSFER_ID,
        transferredFiles: 1,
        skipped: [],
        failed: [],
        cancelled: false,
        transferred: [{ from: SERVER_FILE, to: `${OPENING_FOLDER}/index.html` }],
        errorKind: null,
        error: null,
      },
    });

    await vi.waitFor(() =>
      expect(callsTo("open_downloaded_copy")).toEqual([["open_downloaded_copy", { path: `${OPENING_FOLDER}/index.html` }]]),
    );
    const messages = application.toastStore.getState().toasts.map((toast) => toast.message);
    expect(messages).toContain("Opened a copy of index.html. Changes are not uploaded to the server");
    expect(messages.some((message) => message.startsWith("Copied"))).toBe(false);
    expect(application.undoStore.getState().history.undoable).toEqual([]);
    expect(callsTo("list_directory")).toEqual([]);
  });

  it("opens nothing when the download of a server file is cancelled", async () => {
    const { application } = await composeOnServerFolder();

    await application.fileOperationsStore.getState().openEntry(SERVER_FILE);
    application.fileTransferStore.getState().handleEvent({
      type: "finished",
      finished: {
        transferId: TRANSFER_ID,
        transferredFiles: 0,
        skipped: [],
        failed: [],
        cancelled: true,
        transferred: [],
        errorKind: null,
        error: null,
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(callsTo("open_downloaded_copy")).toEqual([]);
  });

  it("does not drag server files out to other applications, and starts no system drag", async () => {
    const { application } = await composeOnServerFolder();

    expect(application.dragAndDrop.canLeaveWindow([SERVER_FILE])).toBe(false);
    application.dragAndDrop.onLeaveWindow({ paths: [SERVER_FILE], label: "a.txt", mode: "copy" });

    expect(callsTo("start_native_drag")).toEqual([]);
  });

  it("starts no search on a server folder", async () => {
    const { session } = await composeOnServerFolder();

    session.searchStore.getState().open("index");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(callsTo("start_search")).toEqual([]);
  });

  it("never sends a server path to folder watching", async () => {
    await composeOnServerFolder({ keepCalls: true });

    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("watch_folders", { paths: [LOCAL_FOLDER] }));
    expect(watchCallsWithServerPaths()).toEqual([]);
  });

  it("offers Delete permanently and Quick Look in the palette on a server folder, but no trash or search", async () => {
    const { application } = await composeOnServerFolder();
    application.commandPaletteStore.getState().setQuery("");
    const offeredIds = application.commandPaletteStore.getState().results.map((result) => result.item.id);

    expect(offeredIds).toEqual(
      expect.arrayContaining(["command:new-folder", "command:new-file", "command:delete", "command:refresh", "command:quick-look"]),
    );
    for (const forbidden of ["command:trash", "command:search"]) {
      expect(offeredIds).not.toContain(forbidden);
    }
  });
});

describe("a disconnected server folder", () => {
  it("allows none of the changes", async () => {
    const { application, directory } = await composeOnServerFolder();
    directory.getState().markDisconnected(SERVER_FOLDER);
    const clipboard = application.fileClipboardStore.getState();
    Object.defineProperty(document, "elementFromPoint", { value: vi.fn(() => null), configurable: true });
    try {
      await application.fileOperationsStore.getState().createEntry("directory");
      await clipboard.copySelected();
      await clipboard.paste();
      application.fileOperationsStore.getState().requestPermanentDelete();
      application.fileTransferStore
        .getState()
        .handleExternalDrag({ type: "drop", paths: ["/tmp/a.txt"], position: { x: 1, y: 1 } });

      expect(application.fileOperationsStore.getState().pendingDeletion).toBeNull();
      expect(callsTo(...CHANGE_COMMANDS)).toEqual([]);
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
    }
  });
});

describe("local folders next to a server", () => {
  it("keeps creating, copying and dropping local files as before", async () => {
    const { application } = await composeOnServerFolder();
    const session = selectActiveSession(application.workspaceStore.getState());
    await session.navigationStore.getState().navigateTo(LOCAL_FOLDER);
    invoke.mockClear();

    await application.fileOperationsStore.getState().createEntry("directory");

    expect(invoke).toHaveBeenCalledWith("create_entry", { parentPath: LOCAL_FOLDER, kind: "directory" });
    expect(application.dragAndDrop.modeFor([LOCAL_FILE], "/home/ana/docs", { copyKey: false, moveKey: false })).toBe("move");
  });
});
