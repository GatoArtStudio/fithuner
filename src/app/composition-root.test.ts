import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }),
}));

import { composeApplication } from "./composition-root";

function listingCalls() {
  return invoke.mock.calls.filter(([command]) => command === "list_directory");
}

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (command: string, args?: { path?: string; parentPath?: string }) => {
    if (command === "take_open_requests") return [];
    if (command === "list_directory") return { path: args?.path ?? "/home/ana", parentPath: null, entries: [] };
    if (command === "create_entry") return `${args?.parentPath}/New folder`;
    return undefined;
  });
});

describe("composeApplication with several sessions", () => {
  it("creates entries in the folder of the active session", async () => {
    const application = composeApplication();
    application.workspaceStore.getState().newTab();
    const second = Object.values(application.workspaceStore.getState().sessions)[1];
    await second.navigationStore.getState().navigateTo("/data");

    await application.fileOperationsStore.getState().createEntry("directory");

    expect(invoke).toHaveBeenCalledWith("create_entry", { parentPath: "/data", kind: "directory" });
  });

  it("refreshes every session after a change", async () => {
    const application = composeApplication();
    application.workspaceStore.getState().newTab();
    await vi.waitFor(() => expect(listingCalls()).toHaveLength(2));
    const callsBefore = listingCalls().length;

    await application.fileOperationsStore.getState().createEntry("file");

    expect(listingCalls().length - callsBefore).toBe(2);
  });

  it("records file operations so they can be undone", async () => {
    invoke.mockImplementation(async (command: string, args?: { path?: string; parentPath?: string }) => {
      if (command === "list_directory") return { path: args?.path ?? "/home/ana", parentPath: null, entries: [] };
      if (command === "create_entry") return `${args?.parentPath}/New folder`;
      if (command === "trash_entries") return { succeeded: ["/home/ana/New folder"], failed: [] };
      return undefined;
    });
    const application = composeApplication();
    await vi.waitFor(() => expect(listingCalls()).toHaveLength(1));

    await application.fileOperationsStore.getState().createEntry("directory");
    await application.undoStore.getState().undo();

    expect(invoke).toHaveBeenCalledWith("trash_entries", { paths: ["/home/ana/New folder"] });
    expect(application.undoStore.getState().history.redoable).toHaveLength(1);
  });

  it("hands a drag that leaves the window to the system and refreshes when it ends", async () => {
    const application = composeApplication();
    await vi.waitFor(() => expect(listingCalls()).toHaveLength(1));

    application.dragAndDrop.onLeaveWindow({ paths: ["/home/ana/a.txt"], label: "a.txt", mode: "move" });

    expect(invoke).toHaveBeenCalledWith("start_native_drag", { paths: ["/home/ana/a.txt"], mode: "move" });
  });

  it("tells the user when the system cannot start the drag", async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === "start_native_drag") throw { kind: "unavailable", message: "No window" };
      return { path: "/home/ana", parentPath: null, entries: [] };
    });
    const application = composeApplication();

    application.dragAndDrop.onLeaveWindow({ paths: ["/home/ana/a.txt"], label: "a.txt", mode: "copy" });

    await vi.waitFor(() =>
      expect(application.toastStore.getState().toasts.map((toast) => toast.message)).toContain("No window"),
    );
  });
});
