import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }),
}));

import type { SearchMatch } from "../folder-search";
import { selectActiveSession } from "../workspace";
import { composeApplication } from "./composition-root";

const FOLDER = "/home/ana";
const FILE = `${FOLDER}/a.txt`;
const NESTED_FOLDER = `${FOLDER}/docs`;
const NESTED_FILE = `${NESTED_FOLDER}/b.txt`;

/** Commands that would change or read the files behind the search. */
const FILE_COMMANDS = [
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

function fileCommandCalls() {
  return invoke.mock.calls.filter(([command]) => FILE_COMMANDS.includes(command as string));
}

function result(path: string, kind: "file" | "directory" = "file"): SearchMatch {
  const name = path.split("/").pop() ?? path;
  return { path, name, relativeFolder: "", kind, sizeInBytes: 1, modifiedAtMillis: null };
}

async function answer(command: string, args?: { parentPath?: string }) {
    if (command === "list_directory") {
      return {
        path: FOLDER,
        parentPath: "/home",
        entries: [
          { name: "a.txt", path: FILE, kind: "file", isSymlink: false, isHidden: false, sizeInBytes: 1, modifiedAtMillis: null },
        ],
      };
    }
    if (command === "is_trash_view_available") return true;
    if (command === "list_trash") return [];
    if (command === "create_entry") return `${args?.parentPath}/New folder`;
    if (command === "read_clipboard_files") return { paths: [], intent: "copy" };
    if (command === "trash_entries" || command === "delete_entries_permanently" || command === "move_entries") {
      return { succeeded: [], failed: [] };
    }
    return undefined;
}

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(answer);
});

/** Opens the search with results listed, and nothing selected. The folder behind it keeps its own selection. */
async function composeWithSearchResults(matches: SearchMatch[], hiddenFolderSelection: string[] = []) {
  const application = composeApplication();
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("list_directory", expect.anything()));
  const session = selectActiveSession(application.workspaceStore.getState());
  await vi.waitFor(() => expect(session.directoryBrowsingStore.getState().listing).not.toBeNull());
  for (const path of hiddenFolderSelection) session.directoryBrowsingStore.getState().selectOnly(path);
  session.searchStore.setState({ isOpen: true, text: "a", matches, selectedPaths: [], selectionAnchor: null });
  invoke.mockClear();
  return { application, session };
}

describe("search results safety gate", () => {
  it("deletes nothing when results are listed but nothing is selected", async () => {
    const { application } = await composeWithSearchResults([result(FILE)]);

    await application.fileOperationsStore.getState().trashSelected();
    application.fileOperationsStore.getState().requestPermanentDelete();
    await application.fileOperationsStore.getState().confirmDeletion();

    expect(application.fileOperationsStore.getState().pendingDeletion).toBeNull();
    expect(fileCommandCalls()).toEqual([]);
  });

  it("never uses the folder selection hidden behind the search", async () => {
    const { application, session } = await composeWithSearchResults([result(NESTED_FILE)], [FILE]);
    expect(session.directoryBrowsingStore.getState().selectedPaths).toEqual([FILE]);

    await application.fileOperationsStore.getState().trashSelected();
    await application.fileClipboardStore.getState().copySelected();
    await application.fileClipboardStore.getState().cutSelected();

    expect(fileCommandCalls()).toEqual([]);
  });

  it("sends only the outer path when a folder and something inside it are selected", async () => {
    const { application, session } = await composeWithSearchResults([result(NESTED_FOLDER, "directory"), result(NESTED_FILE)]);
    session.searchStore.getState().selectOnly(NESTED_FILE);
    session.searchStore.getState().toggleSelection(NESTED_FOLDER);

    await application.fileOperationsStore.getState().trashSelected();

    expect(invoke).toHaveBeenCalledWith("trash_entries", { paths: [NESTED_FOLDER] });
  });

  it("renames the cursor of a nested selection, not the outer folder", async () => {
    const { application, session } = await composeWithSearchResults([result(NESTED_FOLDER, "directory"), result(NESTED_FILE)]);
    session.searchStore.getState().selectOnly(NESTED_FOLDER);
    session.searchStore.getState().toggleSelection(NESTED_FILE);

    application.fileOperationsStore.getState().startRename();

    expect(application.fileOperationsStore.getState().renamingPath).toBe(NESTED_FILE);
  });

  it("creates nothing and pastes nothing while the search is open", async () => {
    const { application, session } = await composeWithSearchResults([result(FILE)]);
    session.searchStore.getState().selectOnly(FILE);

    await application.fileOperationsStore.getState().createEntry("directory");
    await application.fileOperationsStore.getState().createEntry("file");
    await application.fileClipboardStore.getState().paste();

    expect(fileCommandCalls()).toEqual([]);
  });

  it("pastes into a folder result when that folder is chosen", async () => {
    const { application, session } = await composeWithSearchResults([result(NESTED_FOLDER, "directory")]);
    session.searchStore.getState().selectOnly(NESTED_FOLDER);
    invoke.mockImplementation(async (command: string, args?: { parentPath?: string }) => {
      if (command === "take_open_requests") return [];
      if (command === "read_clipboard_files") return { paths: [FILE], intent: "copy" };
      return answer(command, args);
    });

    await application.fileClipboardStore.getState().paste(NESTED_FOLDER);

    expect(invoke).toHaveBeenCalledWith("start_transfer", expect.objectContaining({ request: expect.anything() }));
  });

  it("forgets the removed results once they are trashed, and keeps the others", async () => {
    const { application, session } = await composeWithSearchResults([result(FILE), result(NESTED_FILE)]);
    session.searchStore.getState().selectOnly(FILE);
    invoke.mockImplementation(async (command: string, args?: { paths?: string[] }) => {
      if (command === "trash_entries") return { succeeded: args?.paths ?? [], failed: [] };
      return answer(command);
    });

    await application.fileOperationsStore.getState().trashSelected();

    expect(session.searchStore.getState().matches.map((match) => match.path)).toEqual([NESTED_FILE]);
    expect(session.searchStore.getState().selectedPaths).toEqual([]);
  });

  it("keeps a result whose trash failed", async () => {
    const { application, session } = await composeWithSearchResults([result(FILE)]);
    session.searchStore.getState().selectOnly(FILE);
    invoke.mockImplementation(async (command: string) => {
      if (command === "trash_entries") return { succeeded: [], failed: [{ path: FILE, error: { kind: "permissionDenied", message: "Denied" } }] };
      return answer(command);
    });

    await application.fileOperationsStore.getState().trashSelected();

    expect(session.searchStore.getState().matches.map((match) => match.path)).toEqual([FILE]);
    expect(session.searchStore.getState().selectedPaths).toEqual([FILE]);
  });
});
