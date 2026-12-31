import { describe, expect, it, vi } from "vitest";
import type { FinishedTransfer } from "../file-transfer";
import { createSearchStore } from "../folder-search";
import {
  applySearchChange,
  bindRenameToSearchResults,
  searchChangeOfOperation,
  searchChangeOfTransfer,
} from "./bind-search-results";

function transfer(mode: "copy" | "move", sources: string[], transferred: { from: string; to: string }[], error: string | null = null): FinishedTransfer {
  return {
    request: { sources, destinationDirectory: "/home/archive", mode },
    result: {
      transferId: "t",
      transferredFiles: transferred.length,
      skipped: [],
      failed: [],
      cancelled: false,
      transferred,
      errorKind: error === null ? null : "unexpected",
      error,
    },
  };
}

describe("searchChangeOfOperation", () => {
  it("follows renames, removes trashed and deleted paths and leaves creations alone", () => {
    expect(searchChangeOfOperation({ type: "renamed", from: "/a", to: "/b" })).toEqual({
      type: "moved",
      moves: [{ from: "/a", to: "/b" }],
    });
    expect(searchChangeOfOperation({ type: "trashed", paths: ["/a"] })).toEqual({ type: "removed", paths: ["/a"] });
    expect(searchChangeOfOperation({ type: "deleted", paths: ["/a"] })).toEqual({ type: "removed", paths: ["/a"] });
    expect(searchChangeOfOperation({ type: "created", path: "/a" })).toBeNull();
  });
});

describe("searchChangeOfTransfer", () => {
  it("changes nothing for a copy", () => {
    expect(searchChangeOfTransfer(transfer("copy", ["/a"], [{ from: "/a", to: "/x/a" }]))).toBeNull();
  });

  it("follows a move that moved every source", () => {
    const finished = transfer("move", ["/a", "/b"], [{ from: "/a", to: "/x/a" }, { from: "/b", to: "/x/b" }]);

    expect(searchChangeOfTransfer(finished)).toEqual({
      type: "moved",
      moves: [{ from: "/a", to: "/x/a" }, { from: "/b", to: "/x/b" }],
    });
  });

  it("reloads when a move only moved some sources", () => {
    expect(searchChangeOfTransfer(transfer("move", ["/a", "/b"], [{ from: "/a", to: "/x/a" }]))).toEqual({ type: "reload" });
  });

  it("reloads when a move lists nothing, as it does when it replaced a file", () => {
    expect(searchChangeOfTransfer(transfer("move", ["/a"], []))).toEqual({ type: "reload" });
  });
});

function openSearch(currentDirectory: string | null = "/home") {
  const searchStore = createSearchStore({
    gateway: { startSearch: vi.fn(), cancelSearch: vi.fn(), subscribe: vi.fn() },
    currentDirectoryPath: () => currentDirectory,
  });
  searchStore.setState({
    isOpen: true,
    text: "a",
    matches: [
      { path: "/home/a.txt", name: "a.txt", relativeFolder: "", kind: "file", sizeInBytes: 1, modifiedAtMillis: null },
    ],
  });
  return searchStore;
}

describe("applySearchChange", () => {
  it("applies the change to every open search and skips closed ones", () => {
    const first = openSearch();
    const second = openSearch();
    const closed = createSearchStore({
      gateway: { startSearch: vi.fn(), cancelSearch: vi.fn(), subscribe: vi.fn() },
      currentDirectoryPath: () => "/home",
    });
    applySearchChange([first, second, closed], { type: "removed", paths: ["/home/a.txt"] });

    expect(first.getState().matches).toEqual([]);
    expect(second.getState().matches).toEqual([]);
    expect(closed.getState().matches).toEqual([]);
  });
});

describe("bindRenameToSearchResults", () => {
  it("cancels a rename when its row leaves the results", () => {
    const searchStore = openSearch();
    const cancelRename = vi.fn();
    bindRenameToSearchResults({ searchStore, renamingPath: () => "/home/a.txt", cancelRename });

    searchStore.getState().removeResults(["/home/a.txt"]);

    expect(cancelRename).toHaveBeenCalledOnce();
  });

  it("keeps the rename while its row is still listed", () => {
    const searchStore = openSearch();
    const cancelRename = vi.fn();
    bindRenameToSearchResults({ searchStore, renamingPath: () => "/home/a.txt", cancelRename });

    searchStore.setState({ status: { type: "searching" } });

    expect(cancelRename).not.toHaveBeenCalled();
  });
});
