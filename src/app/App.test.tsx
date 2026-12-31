import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const savedConnections = vi.hoisted(() => [
  {
    id: "abc",
    name: "Web",
    host: "web.example",
    port: 22,
    username: "ana",
    startFolder: null,
    authMethod: "password",
    privateKeyPath: null,
    isConnected: false,
  },
]);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string) => {
    if (command === "take_open_requests") return [];
    if (command === "list_connections") return savedConnections;
    if (command === "check_for_update") {
      return { currentVersion: "0.1.0", available: null };
    }
    if (command === "load_settings") {
      return {
        appearance: { theme: "system" },
        browsing: { showHiddenFiles: false, confirmBeforeTrash: false },
      };
    }
    if (command === "list_places") {
      return [{ label: "Home", path: "/home/user", kind: "home" }];
    }
    return {
      path: "/home/user",
      parentPath: "/home",
      entries: [
        {
          name: "notes.txt",
          path: "/home/user/notes.txt",
          kind: "file",
          isSymlink: false,
          isHidden: false,
          sizeInBytes: 2048,
          modifiedAtMillis: null,
        },
      ],
    };
  }),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }),
}));

import { App } from "./App";
import { invoke } from "@tauri-apps/api/core";

describe("App", () => {
  it("shows the saved server connections after start", async () => {
    render(<App />);

    expect(await screen.findByRole("button", { name: /Web/ })).toBeTruthy();
  });

  it("does nothing with the file shortcuts while a connection dialog is open", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    expect(screen.getByRole("dialog", { name: "New connection" })).toBeTruthy();
    vi.mocked(invoke).mockClear();

    fireEvent.keyDown(document.body, { key: "N", ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: "p", ctrlKey: true, shiftKey: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(invoke).not.toHaveBeenCalledWith("create_entry", expect.anything());
    expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();
  });

  it("shows the places and the path of the starting folder", async () => {
    render(<App />);

    expect(await screen.findByRole("button", { name: "Home" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "user" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Name" })).toBeTruthy();
  });
});
