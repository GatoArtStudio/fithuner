import { fireEvent, render, screen } from "@testing-library/react";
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
];

function isFileCommand(command: string): boolean {
  return FILE_COMMANDS.includes(command) || command.startsWith("read_") || command.startsWith("summarize_");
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

const ROUTES: { name: string; key: KeyboardEventInit }[] = [
  { name: "Delete", key: { key: "Delete" } },
  { name: "Shift+Delete", key: { key: "Delete", shiftKey: true } },
  { name: "Backspace", key: { key: "Backspace" } },
  { name: "F2", key: { key: "F2" } },
  { name: "Enter", key: { key: "Enter" } },
  { name: "Space", key: { key: " " } },
  { name: "Ctrl+C", key: { key: "c", ctrlKey: true } },
  { name: "Ctrl+X", key: { key: "x", ctrlKey: true } },
  { name: "Ctrl+V", key: { key: "v", ctrlKey: true } },
  { name: "Ctrl+Z", key: { key: "z", ctrlKey: true } },
  { name: "Ctrl+A", key: { key: "a", ctrlKey: true } },
  { name: "ArrowDown", key: { key: "ArrowDown" } },
  { name: "ArrowUp", key: { key: "ArrowUp" } },
  { name: "ArrowLeft", key: { key: "ArrowLeft" } },
  { name: "ArrowRight", key: { key: "ArrowRight" } },
  { name: "Home", key: { key: "Home" } },
  { name: "End", key: { key: "End" } },
];

async function openPathEditWithFileSelected() {
  render(<App />);
  fireEvent.click(await screen.findByRole("option", { name: /a\.txt/ }));
  fireEvent.keyDown(window, { key: "l", ctrlKey: true });
  const input = await screen.findByRole("textbox", { name: "Path" });
  invoke.mockClear();
  return input;
}

describe("keys typed in the path field", () => {
  for (const route of ROUTES) {
    it(`does not act on the selected file with ${route.name} and keeps its default`, async () => {
      const input = await openPathEditWithFileSelected();

      const isNotPrevented = fireEvent.keyDown(input, route.key);

      expect(invoke.mock.calls.filter(([command]) => isFileCommand(command as string))).toEqual([]);
      expect(isNotPrevented).toBe(true);
    });
  }
});
