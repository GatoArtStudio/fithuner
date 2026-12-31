import { describe, expect, it } from "vitest";
import type { ClipboardFiles } from "../entities/clipboard";
import { chooseClipboardSource, snapshotOf, type InternalClipboard } from "./choose-clipboard-source";

const LOCAL_STALE: ClipboardFiles = { paths: ["/home/ana/old.txt"], intent: "copy" };
const EMPTY: ClipboardFiles = { paths: [], intent: "copy" };

function internalCopyOf(system: ClipboardFiles, paths = ["remote://abc/var/index.html"]): InternalClipboard {
  return { paths, intent: "copy", systemSnapshot: snapshotOf(system) };
}

describe("chooseClipboardSource", () => {
  it("uses the system clipboard when nothing was copied inside Fithuner", () => {
    expect(chooseClipboardSource(null, LOCAL_STALE)).toBe("system");
    expect(chooseClipboardSource(null, EMPTY)).toBe("none");
  });

  it("pastes the server files, not the stale local files that were on the system clipboard", () => {
    const internal = internalCopyOf(LOCAL_STALE);

    expect(chooseClipboardSource(internal, LOCAL_STALE)).toBe("internal");
  });

  it("pastes the server files when the system clipboard holds nothing", () => {
    const internal = internalCopyOf(EMPTY);

    expect(chooseClipboardSource(internal, EMPTY)).toBe("internal");
  });

  it("lets files copied in another application after the server copy win", () => {
    const internal = internalCopyOf(LOCAL_STALE);
    const newerSystem: ClipboardFiles = { paths: ["/home/ana/photo.png"], intent: "copy" };

    expect(chooseClipboardSource(internal, newerSystem)).toBe("system");
  });

  it("lets a newer cut in another application win as well", () => {
    const internal = internalCopyOf(EMPTY);

    expect(chooseClipboardSource(internal, { paths: ["/home/ana/a.txt"], intent: "cut" })).toBe("system");
  });

  it("keeps the server files when the system clipboard only holds text", () => {
    const internal = internalCopyOf(EMPTY);

    expect(chooseClipboardSource(internal, EMPTY)).toBe("internal");
  });
});
