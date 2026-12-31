import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }),
}));

import { selectActiveSession } from "../workspace";
import { composeApplication } from "./composition-root";

const FOLDER = "/home/ana";
const FILE = `${FOLDER}/a.txt`;

/** Commands that would change or read the hidden folder, the clipboard or the transfers. */
const FOLDER_COMMANDS = [
  "trash_entries",
  "delete_entries_permanently",
  "rename_entry",
  "create_entry",
  "move_entries",
  "restore_entries",
  "start_transfer",
  "copy_files_to_clipboard",
  "read_clipboard_files",
  "clear_cut_marker",
  "open_entry",
];

function folderCommandCalls() {
  return invoke.mock.calls.filter(([command]) => FOLDER_COMMANDS.includes(command as string));
}

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (command: string, args?: { path?: string; parentPath?: string }) => {
    if (command === "take_open_requests") return [];
    if (command === "list_directory") {
      return {
        path: args?.path ?? FOLDER,
        parentPath: "/home",
        entries: [
          { name: "a.txt", path: FILE, kind: "file", isSymlink: false, isHidden: false, sizeInBytes: 1, modifiedAtMillis: null },
        ],
      };
    }
    if (command === "is_trash_view_available") return true;
    if (command === "list_trash") return [];
    if (command === "create_entry") return `${args?.parentPath}/New folder`;
    if (command === "read_clipboard_files") return { paths: [FILE], intent: "copy" };
    if (command === "trash_entries" || command === "delete_entries_permanently" || command === "move_entries") {
      return { succeeded: [], failed: [] };
    }
    return undefined;
  });
});

async function composeWithTrashOpenOverSelection() {
  const application = composeApplication();
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("list_directory", expect.anything()));
  const session = selectActiveSession(application.workspaceStore.getState());
  await vi.waitFor(() => expect(session.directoryBrowsingStore.getState().listing).not.toBeNull());

  await application.fileOperationsStore.getState().createEntry("file");
  session.directoryBrowsingStore.getState().selectOnly(FILE);
  application.openTrash();
  await vi.waitFor(() => expect(session.trashViewStore.getState().isOpen).toBe(true));
  // The folder keeps its selection behind the trash view; the gate must keep it unreachable.
  session.directoryBrowsingStore.getState().selectOnly(FILE);
  invoke.mockClear();
  return { application, session };
}

describe("trash view safety gate", () => {
  it("moves nothing to the trash from the hidden selection", async () => {
    const { application } = await composeWithTrashOpenOverSelection();

    await application.fileOperationsStore.getState().trashSelected();

    expect(folderCommandCalls()).toEqual([]);
  });

  it("neither asks for nor deletes the hidden selection permanently", async () => {
    const { application } = await composeWithTrashOpenOverSelection();

    application.fileOperationsStore.getState().requestPermanentDelete();
    await application.fileOperationsStore.getState().confirmDeletion();

    expect(application.fileOperationsStore.getState().pendingDeletion).toBeNull();
    expect(folderCommandCalls()).toEqual([]);
  });

  it("does not start a rename of the hidden selection", async () => {
    const { application } = await composeWithTrashOpenOverSelection();

    application.fileOperationsStore.getState().startRename();
    await application.fileOperationsStore.getState().commitRename("renamed.txt");

    expect(application.fileOperationsStore.getState().renamingPath).toBeNull();
    expect(folderCommandCalls()).toEqual([]);
  });

  it("creates nothing in the hidden folder", async () => {
    const { application } = await composeWithTrashOpenOverSelection();

    await application.fileOperationsStore.getState().createEntry("directory");

    expect(folderCommandCalls()).toEqual([]);
  });

  it("copies and cuts nothing from the hidden selection", async () => {
    const { application } = await composeWithTrashOpenOverSelection();

    await application.fileClipboardStore.getState().copySelected();
    await application.fileClipboardStore.getState().cutSelected();

    expect(folderCommandCalls()).toEqual([]);
  });

  it("pastes nothing into the hidden folder", async () => {
    const { application } = await composeWithTrashOpenOverSelection();

    await application.fileClipboardStore.getState().paste();

    expect(folderCommandCalls()).toEqual([]);
  });

  it("undoes nothing that would touch the hidden folder", async () => {
    const { application } = await composeWithTrashOpenOverSelection();
    expect(application.undoStore.getState().history.undoable).toHaveLength(1);

    await application.undoStore.getState().undo();

    expect(folderCommandCalls()).toEqual([]);
  });

  it("accepts no drop from another application into the hidden folder", async () => {
    const elementFromPoint = vi.fn(() => null);
    Object.defineProperty(document, "elementFromPoint", { value: elementFromPoint, configurable: true });
    try {
      const { application } = await composeWithTrashOpenOverSelection();

      application.fileTransferStore
        .getState()
        .handleExternalDrag({ type: "drop", paths: ["/tmp/outside.txt"], position: { x: 1, y: 1 } });

      expect(application.fileTransferStore.getState().externalDropTarget).toBeNull();
      expect(folderCommandCalls()).toEqual([]);
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("purges only after the confirmation, and the trash store never purges on its own", async () => {
    const { application } = await composeWithTrashOpenOverSelection();
    invoke.mockImplementation(async (command: string) => {
      if (command === "list_trash") return [{ id: "t1", name: "old.txt", originalPath: "/x/old.txt", originalParentPath: "/x", deletedAtMillis: null, kind: "file", sizeInBytes: 1 }];
      return { succeeded: [], failed: [] };
    });
    await application.trashStore.getState().load();

    application.trashStore.getState().requestEmpty();
    expect(invoke).not.toHaveBeenCalledWith("purge_trashed_entries", expect.anything());

    application.trashStore.getState().cancelPurge();
    expect(application.trashStore.getState().pendingPurge).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith("purge_trashed_entries", expect.anything());
  });
});
