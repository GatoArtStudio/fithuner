import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }),
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 34,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, start: index * 34 })),
    scrollToIndex: vi.fn(),
  }),
}));

import { App } from "./App";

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
  invoke.mockImplementation(async (command: string) => {
    if (command === "take_open_requests") return [];
    if (command === "load_settings") {
      return {
        appearance: { theme: "system" },
        browsing: { showHiddenFiles: false, confirmBeforeTrash: false },
      };
    }
    if (command === "check_for_update") return { currentVersion: "0.1.0", available: null };
    if (command === "list_places") return [{ label: "Home", path: "/home/user", kind: "home" }];
    if (command === "is_trash_view_available") return true;
    if (command === "list_trash") return [];
    if (command === "create_entry") return "/home/user/New file";
    if (command === "list_directory") {
      return {
        path: "/home/user",
        parentPath: "/home",
        entries: [
          {
            name: "a.txt",
            path: "/home/user/a.txt",
            kind: "file",
            isSymlink: false,
            isHidden: false,
            sizeInBytes: 1,
            modifiedAtMillis: null,
          },
        ],
      };
    }
    return undefined;
  });
});

async function openTrashAfterCreatingAFile() {
  render(<App />);
  await screen.findByRole("option", { name: /a\.txt/ });
  // Creating a file leaves an undoable action in the history, which the trash must not be able to undo.
  fireEvent.keyDown(window, { key: "n", ctrlKey: true, altKey: true });
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("create_entry", expect.anything()));
  fireEvent.click(screen.getByRole("button", { name: "Trash" }));
  await screen.findByRole("listbox", { name: "Trash contents" });
  invoke.mockClear();
}

const ROUTES: { name: string; key: KeyboardEventInit }[] = [
  { name: "Delete", key: { key: "Delete" } },
  { name: "Shift+Delete", key: { key: "Delete", shiftKey: true } },
  { name: "F2", key: { key: "F2" } },
  { name: "Ctrl+C", key: { key: "c", ctrlKey: true } },
  { name: "Ctrl+X", key: { key: "x", ctrlKey: true } },
  { name: "Ctrl+V", key: { key: "v", ctrlKey: true } },
  { name: "Ctrl+Z", key: { key: "z", ctrlKey: true } },
  { name: "Ctrl+Shift+Z", key: { key: "z", ctrlKey: true, shiftKey: true } },
  { name: "Ctrl+Shift+N", key: { key: "N", ctrlKey: true, shiftKey: true } },
  { name: "Ctrl+Alt+N", key: { key: "n", ctrlKey: true, altKey: true } },
  { name: "Space", key: { key: " " } },
];

describe("keyboard shortcuts while the trash is shown", () => {
  for (const route of ROUTES) {
    it(`does not reach the hidden folder with ${route.name}`, async () => {
      await openTrashAfterCreatingAFile();

      fireEvent.keyDown(document.activeElement ?? window, route.key);

      expect(folderCommandCalls()).toEqual([]);
      expect(screen.queryByRole("textbox")).toBeNull();
    });
  }
});
