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

const listTrashCalls = () => invoke.mock.calls.filter(([command]) => command === "list_trash").length;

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
      return { path: "/home/user", parentPath: "/home", entries: [] };
    }
    return undefined;
  });
});

async function openTrashFromSidebar() {
  render(<App />);
  await screen.findByRole("button", { name: "Home" });
  fireEvent.click(screen.getByRole("button", { name: "Trash" }));
  await screen.findByRole("listbox", { name: "Trash contents" });
}

describe("trash in the sidebar and the pane", () => {
  it("marks the Trash entry as the current page and shows Trash as the tab title", async () => {
    await openTrashFromSidebar();

    expect(screen.getByRole("button", { name: "Trash" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("button", { name: "Home" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("tab", { name: /Trash/ })).toBeTruthy();
  });

  it("closes the trash when a place is opened, even the folder that is already shown", async () => {
    await openTrashFromSidebar();

    fireEvent.click(screen.getByRole("button", { name: "Home" }));

    await waitFor(() => expect(screen.queryByRole("listbox", { name: "Trash contents" })).toBeNull());
  });

  it("reloads the trash list with the refresh button and with F5", async () => {
    await openTrashFromSidebar();
    const callsBefore = listTrashCalls();

    fireEvent.click(screen.getByRole("button", { name: "Refresh (F5)" }));
    await waitFor(() => expect(listTrashCalls()).toBe(callsBefore + 1));

    fireEvent.keyDown(window, { key: "F5" });
    await waitFor(() => expect(listTrashCalls()).toBe(callsBefore + 2));
  });

  it("hides the folder breadcrumbs and the folder toggles while the trash is shown", async () => {
    await openTrashFromSidebar();

    expect(screen.queryByRole("navigation", { name: /breadcrumb/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "user" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show hidden files" })).toBeNull();
  });
});
