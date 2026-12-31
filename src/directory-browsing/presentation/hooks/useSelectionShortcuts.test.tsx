import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { DirectoryListing, FileEntry } from "../../domain/entities/file-entry";
import { createDirectoryBrowsingStore, type DirectoryBrowsingStore } from "../../application/stores/directory-browsing-store";
import { DirectoryBrowsingProvider } from "../context/DirectoryBrowsingContext";
import { useSelectionShortcuts } from "./useSelectionShortcuts";

function entry(name: string, isHidden = false): FileEntry {
  return { name, path: `/home/${name}`, kind: "file", isSymlink: false, isHidden, sizeInBytes: 1, modifiedAtMillis: null };
}

async function setup(isBlocked = false): Promise<DirectoryBrowsingStore> {
  const listing: DirectoryListing = {
    path: "/home",
    parentPath: null,
    entries: [entry("b"), entry("a"), entry(".config", true)],
  };
  const store = createDirectoryBrowsingStore({ listDirectory: vi.fn().mockResolvedValue(listing) });
  await store.getState().openDirectory("/home");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DirectoryBrowsingProvider store={store}>{children}</DirectoryBrowsingProvider>
  );
  renderHook(() => useSelectionShortcuts(isBlocked), { wrapper });
  return store;
}

function press(init: KeyboardEventInit, target: EventTarget = window): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { cancelable: true, bubbles: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("useSelectionShortcuts", () => {
  it("selects all visible entries in the order the list shows them with Ctrl+A", async () => {
    const store = await setup();

    const event = press({ key: "a", ctrlKey: true });

    expect(store.getState().selectedPaths).toEqual(["/home/a", "/home/b"]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("accepts Cmd+A on macOS", async () => {
    const store = await setup();

    press({ key: "a", metaKey: true });

    expect(store.getState().selectedPaths).toEqual(["/home/a", "/home/b"]);
  });

  it("inverts the visible selection with Ctrl+Shift+A", async () => {
    const store = await setup();
    store.getState().selectOnly("/home/a");

    press({ key: "A", ctrlKey: true, shiftKey: true });

    expect(store.getState().selectedPaths).toEqual(["/home/b"]);
  });

  it("toggles hidden files with Ctrl+H but not with Cmd+H", async () => {
    const store = await setup();

    press({ key: "h", metaKey: true });
    expect(store.getState().showHidden).toBe(false);

    press({ key: "h", ctrlKey: true });
    expect(store.getState().showHidden).toBe(true);
  });

  it("ignores the shortcuts while typing in an input", async () => {
    const store = await setup();
    const input = document.createElement("input");
    document.body.append(input);

    const event = press({ key: "a", ctrlKey: true }, input);

    expect(store.getState().selectedPaths).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    input.remove();
  });

  it("ignores the shortcuts when the event was already handled", async () => {
    const store = await setup();
    const handled = (event: Event) => event.preventDefault();
    window.addEventListener("keydown", handled, { once: true, capture: true });

    press({ key: "a", ctrlKey: true });

    expect(store.getState().selectedPaths).toEqual([]);
  });

  it("does nothing while blocked", async () => {
    const store = await setup(true);

    press({ key: "a", ctrlKey: true });
    press({ key: "h", ctrlKey: true });

    expect(store.getState()).toMatchObject({ selectedPaths: [], showHidden: false });
  });
});
