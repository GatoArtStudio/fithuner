import { describe, expect, it, vi } from "vitest";
import type { DirectoryListing, FileEntry } from "../../domain/entities/file-entry";
import { createDirectoryBrowsingStore } from "./directory-browsing-store";

function entry(name: string, isHidden = false): FileEntry {
  return {
    name,
    path: `/home/${name}`,
    kind: "file",
    isSymlink: false,
    isHidden,
    sizeInBytes: 1,
    modifiedAtMillis: null,
  };
}

const PATHS = ["/home/a", "/home/b", "/home/c", "/home/d", "/home/e"];

function storeWithEntries(entries: FileEntry[]) {
  const listing: DirectoryListing = { path: "/home", parentPath: null, entries };
  const store = createDirectoryBrowsingStore({ listDirectory: vi.fn().mockResolvedValue(listing) });
  return store;
}

async function openedStore(entries: FileEntry[]) {
  const store = storeWithEntries(entries);
  await store.getState().openDirectory("/home");
  return store;
}

describe("directory browsing selection", () => {
  it("sets the anchor on a click and moves it on a Ctrl+click", () => {
    const store = storeWithEntries([]);

    store.getState().selectOnly("/home/a");
    expect(store.getState().selectionAnchor).toBe("/home/a");

    store.getState().toggleSelection("/home/c");
    expect(store.getState().selectionAnchor).toBe("/home/c");
    expect(store.getState().selectedPaths).toEqual(["/home/a", "/home/c"]);
  });

  it("extends the selection from the anchor and keeps the anchor", () => {
    const store = storeWithEntries([]);
    store.getState().selectOnly("/home/b");

    store.getState().extendSelectionTo("/home/d", PATHS, false);

    expect(store.getState().selectedPaths).toEqual(["/home/b", "/home/c", "/home/d"]);
    expect(store.getState().selectionAnchor).toBe("/home/b");
  });

  it("adds a range to the selection when additive", () => {
    const store = storeWithEntries([]);
    store.getState().selectOnly("/home/a");
    store.getState().toggleSelection("/home/e");

    store.getState().extendSelectionTo("/home/c", PATHS, true);

    expect(store.getState().selectedPaths).toEqual(["/home/a", "/home/e", "/home/d", "/home/c"]);
  });

  it("selects all and inverts the selection among the given paths", () => {
    const store = storeWithEntries([]);
    store.getState().selectOnly("/home/b");

    store.getState().invertSelection(PATHS);
    expect(store.getState().selectedPaths).toEqual(["/home/a", "/home/c", "/home/d", "/home/e"]);

    store.getState().selectAll(PATHS);
    expect(store.getState().selectedPaths).toHaveLength(PATHS.length);
  });

  it("clears the anchor with the selection", () => {
    const store = storeWithEntries([]);
    store.getState().selectOnly("/home/a");

    store.getState().clearSelection();

    expect(store.getState()).toMatchObject({ selectedPaths: [], selectionAnchor: null });
  });

  it("resets the anchor when a folder opens", async () => {
    const store = await openedStore([entry("a")]);
    store.getState().selectOnly("/home/a");

    await store.getState().openDirectory("/home");

    expect(store.getState()).toMatchObject({ selectedPaths: [], selectionAnchor: null });
  });

  it("resets the anchor when a folder is marked disconnected", () => {
    const store = storeWithEntries([]);
    store.getState().selectOnly("/home/a");

    store.getState().markDisconnected("remote://abc/var");

    expect(store.getState()).toMatchObject({ selectedPaths: [], selectionAnchor: null });
  });

  it("drops a vanished anchor when the folder reloads", async () => {
    const listDirectory = vi
      .fn()
      .mockResolvedValueOnce({ path: "/home", parentPath: null, entries: [entry("a"), entry("b")] })
      .mockResolvedValueOnce({ path: "/home", parentPath: null, entries: [entry("b")] });
    const store = createDirectoryBrowsingStore({ listDirectory });
    await store.getState().openDirectory("/home");
    store.getState().selectOnly("/home/a");
    store.getState().toggleSelection("/home/b");

    await store.getState().reload();

    expect(store.getState()).toMatchObject({ selectedPaths: ["/home/b"], selectionAnchor: "/home/b" });
  });

  it("drops hidden entries from the selection when hidden files are hidden", async () => {
    const store = await openedStore([entry("a"), entry(".secret", true), entry("c")]);
    store.getState().setShowHidden(true);
    store.getState().selectOnly("/home/.secret");
    store.getState().toggleSelection("/home/a");

    store.getState().toggleShowHidden();

    expect(store.getState().showHidden).toBe(false);
    expect(store.getState()).toMatchObject({ selectedPaths: ["/home/a"], selectionAnchor: "/home/a" });
  });

  it("clears the anchor when the anchor is a hidden entry that gets hidden", async () => {
    const store = await openedStore([entry("a"), entry(".secret", true)]);
    store.getState().setShowHidden(true);
    store.getState().selectOnly("/home/a");
    store.getState().toggleSelection("/home/.secret");

    store.getState().setShowHidden(false);

    expect(store.getState()).toMatchObject({ selectedPaths: ["/home/a"], selectionAnchor: null });
  });

  it("keeps the selection array when showing hidden files", async () => {
    const store = await openedStore([entry("a"), entry(".secret", true)]);
    store.getState().selectOnly("/home/a");
    const before = store.getState().selectedPaths;

    store.getState().setShowHidden(true);

    expect(store.getState().selectedPaths).toBe(before);
  });

  it("keeps the selection array when nothing changes", () => {
    const store = storeWithEntries([]);
    store.getState().selectOnly("/home/a");
    const before = store.getState().selectedPaths;

    store.getState().selectOnly("/home/a");
    store.getState().clearSelection();
    store.getState().clearSelection();

    expect(store.getState().selectedPaths).not.toBe(before);
    const empty = store.getState().selectedPaths;
    store.getState().clearSelection();
    expect(store.getState().selectedPaths).toBe(empty);
  });

  it("does not select an entry that is hidden from the list", async () => {
    const store = await openedStore([entry("a"), entry(".secret", true)]);
    store.getState().selectOnly("/home/a");

    store.getState().selectOnly("/home/.secret");
    expect(store.getState().selectedPaths).toEqual([]);

    store.getState().setShowHidden(true);
    store.getState().selectOnly("/home/.secret");
    expect(store.getState().selectedPaths).toEqual(["/home/.secret"]);
  });

  it("deselects an entry that became hidden when the folder reloads", async () => {
    const listDirectory = vi
      .fn()
      .mockResolvedValueOnce({ path: "/home", parentPath: null, entries: [entry("a"), entry("b")] })
      .mockResolvedValueOnce({ path: "/home", parentPath: null, entries: [entry("a", true), entry("b")] });
    const store = createDirectoryBrowsingStore({ listDirectory });
    await store.getState().openDirectory("/home");
    store.getState().selectAll(["/home/a", "/home/b"]);

    await store.getState().reload();

    expect(store.getState().selectedPaths).toEqual(["/home/b"]);
  });
});
