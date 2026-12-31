import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
type EventHandler = (event: { payload: unknown }) => void;
const listeners = vi.hoisted(() => new Map<string, EventHandler>());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, handler: EventHandler) => {
    listeners.set(name, handler);
    return () => listeners.delete(name);
  }),
}));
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

const FILE = "/home/user/a.txt";
const OTHER_FILE = "/home/user/docs/b.txt";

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
];

function fileCommandCalls() {
  return invoke.mock.calls.filter(([command]) => FILE_COMMANDS.includes(command as string));
}

function matchOf(path: string) {
  const name = path.split("/").pop() ?? path;
  return { path, name, relativeFolder: "", kind: "file", sizeInBytes: 1, modifiedAtMillis: null };
}

beforeEach(() => {
  invoke.mockReset();
  listeners.clear();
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
    if (command === "start_search") return "search-1";
    if (command === "list_directory") {
      return {
        path: "/home/user",
        parentPath: "/home",
        entries: [
          { name: "a.txt", path: FILE, kind: "file", isSymlink: false, isHidden: false, sizeInBytes: 1, modifiedAtMillis: null },
        ],
      };
    }
    if (command === "trash_entries") return { succeeded: [], failed: [] };
    return undefined;
  });
});

/** Opens the search from the keyboard, types a query and lists the given results. The search box keeps focus. */
async function openSearchWithResults(paths: string[]) {
  render(<App />);
  await screen.findByRole("option", { name: /a\.txt/ });
  fireEvent.keyDown(window, { key: "f", ctrlKey: true });
  const input = await screen.findByRole("searchbox", { name: "Search" });
  fireEvent.change(input, { target: { value: "a" } });
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_search", expect.anything()));
  act(() => listeners.get("search-matches")?.({ payload: { searchId: "search-1", matches: paths.map(matchOf) } }));
  await within(screen.getByRole("listbox", { name: "Search results" })).findAllByRole("option");
  return input;
}

describe("keyboard shortcuts with search results listed", () => {
  it("deletes nothing with Delete when results are listed and nothing is selected", async () => {
    await openSearchWithResults([FILE]);
    const list = screen.getByRole("listbox", { name: "Search results" });
    list.focus();

    fireEvent.keyDown(list, { key: "Delete" });

    expect(fileCommandCalls()).toEqual([]);
    expect(screen.getByRole("option", { name: /a\.txt/ }).getAttribute("aria-selected")).toBe("false");
  });

  it("touches no file when Delete, Ctrl+A or Ctrl+X is typed in the search box", async () => {
    const input = await openSearchWithResults([FILE]);

    fireEvent.keyDown(input, { key: "Delete" });
    fireEvent.keyDown(input, { key: "a", ctrlKey: true });
    fireEvent.keyDown(input, { key: "x", ctrlKey: true });

    expect(fileCommandCalls()).toEqual([]);
    expect(screen.getByRole("option", { name: /a\.txt/ }).getAttribute("aria-selected")).toBe("false");
  });

  it("selects every result with Ctrl+A when the list has focus", async () => {
    await openSearchWithResults([FILE, OTHER_FILE]);
    const list = screen.getByRole("listbox", { name: "Search results" });
    list.focus();

    fireEvent.keyDown(list, { key: "a", ctrlKey: true });

    const rows = within(list).getAllByRole("option");
    expect(rows.every((row) => row.getAttribute("aria-selected") === "true")).toBe(true);
    expect(fileCommandCalls()).toEqual([]);
  });

  it("does not use the folder row that was selected before the search opened", async () => {
    render(<App />);
    const folderRow = await screen.findByRole("option", { name: /a\.txt/ });
    fireEvent.click(folderRow);
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const input = await screen.findByRole("searchbox", { name: "Search" });
    fireEvent.change(input, { target: { value: "b" } });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_search", expect.anything()));
    act(() => listeners.get("search-matches")?.({ payload: { searchId: "search-1", matches: [matchOf(OTHER_FILE)] } }));
    const list = await screen.findByRole("listbox", { name: "Search results" });
    list.focus();

    fireEvent.keyDown(list, { key: "Delete" });
    fireEvent.keyDown(list, { key: "F2" });

    expect(fileCommandCalls()).toEqual([]);
    expect(screen.queryByRole("textbox", { name: "New name" })).toBeNull();
  });
});
