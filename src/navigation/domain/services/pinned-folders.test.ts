import { describe, expect, it } from "vitest";
import {
  MAX_PINNED_FOLDERS,
  isPinned,
  movePinnedFolder,
  pinFolder,
  pinnedFolderLabel,
  unpinFolder,
} from "./pinned-folders";

describe("pinned folders", () => {
  it("appends a folder that is not pinned yet", () => {
    expect(pinFolder(["/a"], "/b")).toEqual(["/a", "/b"]);
  });

  it("returns the same list when the folder is already pinned", () => {
    const folders = ["/a", "/b"];

    expect(pinFolder(folders, "/a")).toBe(folders);
  });

  it("returns the same list when the limit is reached", () => {
    const folders = Array.from({ length: MAX_PINNED_FOLDERS }, (_, index) => `/folder-${index}`);

    expect(pinFolder(folders, "/one-more")).toBe(folders);
  });

  it("removes a pinned folder and keeps the order of the others", () => {
    expect(unpinFolder(["/a", "/b", "/c"], "/b")).toEqual(["/a", "/c"]);
  });

  it("returns the same list when unpinning a folder that is not pinned", () => {
    const folders = ["/a"];

    expect(unpinFolder(folders, "/b")).toBe(folders);
  });

  it("reports whether a folder is pinned", () => {
    expect(isPinned(["/a"], "/a")).toBe(true);
    expect(isPinned(["/a"], "/b")).toBe(false);
  });

  it("moves a folder one step up or down", () => {
    expect(movePinnedFolder(["/a", "/b", "/c"], "/b", -1)).toEqual(["/b", "/a", "/c"]);
    expect(movePinnedFolder(["/a", "/b", "/c"], "/b", 1)).toEqual(["/a", "/c", "/b"]);
  });

  it("does not move a folder past either end", () => {
    const folders = ["/a", "/b"];

    expect(movePinnedFolder(folders, "/a", -1)).toBe(folders);
    expect(movePinnedFolder(folders, "/b", 1)).toBe(folders);
  });

  it("does not move a folder that is not pinned", () => {
    const folders = ["/a", "/b"];

    expect(movePinnedFolder(folders, "/c", 1)).toBe(folders);
  });

  it("labels a folder with its last path segment", () => {
    expect(pinnedFolderLabel("/home/ana/Projects")).toBe("Projects");
    expect(pinnedFolderLabel("/home/ana/Projects/")).toBe("Projects");
    expect(pinnedFolderLabel("C:\\Users\\ana")).toBe("ana");
  });

  it("labels a root with its full path", () => {
    expect(pinnedFolderLabel("/")).toBe("/");
    expect(pinnedFolderLabel("C:\\")).toBe("C:\\");
  });
});

describe("pinnedFolderLabel for a remote location", () => {
  it("labels a remote root with its connection id", () => {
    expect(pinnedFolderLabel("remote://abc/")).toBe("abc");
  });

  it("labels a remote folder with its last segment", () => {
    expect(pinnedFolderLabel("remote://abc/var/www")).toBe("www");
  });
});
