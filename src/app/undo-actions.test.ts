import { describe, expect, it } from "vitest";
import type { FileOperationEvent } from "../file-operations";
import type { FinishedTransfer } from "../file-transfer";
import { undoActionFromOperation, undoActionFromTransfer } from "./undo-actions";

function finished(mode: "copy" | "move", transferred: { from: string; to: string }[], error: string | null = null): FinishedTransfer {
  return {
    request: { sources: transferred.map((entry) => entry.from), destinationDirectory: "/dest", mode },
    result: {
      transferId: "t1",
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

describe("undoActionFromOperation", () => {
  it("maps rename, create and trash events", () => {
    expect(undoActionFromOperation({ type: "renamed", from: "/a", to: "/b" })).toEqual({ type: "rename", from: "/a", to: "/b" });
    expect(undoActionFromOperation({ type: "created", path: "/a" })).toEqual({ type: "create", path: "/a" });
    expect(undoActionFromOperation({ type: "trashed", paths: ["/a"] })).toEqual({ type: "trash", paths: ["/a"] });
  });

  it.each<FileOperationEvent>([
    { type: "renamed", from: "remote://abc/var/a.html", to: "remote://abc/var/b.html" },
    { type: "renamed", from: "/home/ana/a.txt", to: "remote://abc/var/a.txt" },
    { type: "created", path: "remote://abc/var/New folder" },
    { type: "trashed", paths: ["/home/ana/a.txt", "remote://abc/var/b.html"] },
  ])("never records an operation that touches a server: %j", (event) => {
    expect(undoActionFromOperation(event)).toBeNull();
  });
});

describe("undoActionFromTransfer", () => {
  it("turns a move into exact moves", () => {
    const moves = [{ from: "/src/a", to: "/dest/a" }];

    expect(undoActionFromTransfer(finished("move", moves))).toEqual({ type: "move", moves });
  });

  it("turns a copy into the paths of the new copies", () => {
    const action = undoActionFromTransfer(finished("copy", [{ from: "/src/a", to: "/dest/a (2)" }]));

    expect(action).toEqual({ type: "copy", paths: ["/dest/a (2)"] });
  });

  it.each([
    ["from a server", ["remote://abc/var/a.txt"], "/dest"],
    ["to a server", ["/src/a"], "remote://abc/srv"],
    ["between two servers", ["remote://abc/var/a.txt"], "remote://xyz/data"],
  ])("never records a transfer %s", (_label, sources, destinationDirectory) => {
    const transfer = finished("copy", [{ from: sources[0], to: "/dest/a" }]);
    transfer.request = { ...transfer.request, sources, destinationDirectory };

    expect(undoActionFromTransfer(transfer)).toBeNull();
  });

  it("records nothing when nothing new was created or the transfer failed", () => {
    expect(undoActionFromTransfer(finished("copy", []))).toBeNull();
    expect(undoActionFromTransfer(finished("move", [{ from: "/a", to: "/b" }], "disk full"))).toBeNull();
  });
});

describe("permanent deletion", () => {
  it("is never undoable", () => {
    expect(undoActionFromOperation({ type: "deleted", paths: ["/home/ana/a.txt"] })).toBeNull();
  });
});
