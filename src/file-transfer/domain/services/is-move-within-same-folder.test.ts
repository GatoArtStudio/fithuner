import { describe, expect, it } from "vitest";
import { isMoveWithinSameFolder } from "./is-move-within-same-folder";

describe("isMoveWithinSameFolder", () => {
  it("detects entries already inside the destination", () => {
    expect(isMoveWithinSameFolder(["/home/a.txt", "/home/photos"], "/home")).toBe(true);
    expect(isMoveWithinSameFolder(["/home/a.txt"], "/home/")).toBe(true);
    expect(isMoveWithinSameFolder(["/a.txt"], "/")).toBe(true);
    expect(isMoveWithinSameFolder(["C:\\data\\a.txt"], "C:\\data")).toBe(true);
  });

  it("accepts moves that change the folder", () => {
    expect(isMoveWithinSameFolder(["/home/a.txt"], "/home/docs")).toBe(false);
    expect(isMoveWithinSameFolder(["/home/a.txt", "/other/b.txt"], "/home")).toBe(false);
  });

  it("ignores an empty selection", () => {
    expect(isMoveWithinSameFolder([], "/home")).toBe(false);
  });
});

describe("isMoveWithinSameFolder for remote locations", () => {
  it("detects entries already inside a remote destination", () => {
    expect(isMoveWithinSameFolder(["remote://abc/var/www"], "remote://abc/var/")).toBe(true);
    expect(isMoveWithinSameFolder(["remote://abc/var"], "remote://abc/")).toBe(true);
  });

  it("detects a move between different folders or connections", () => {
    expect(isMoveWithinSameFolder(["remote://abc/var/www"], "remote://abc/")).toBe(false);
    expect(isMoveWithinSameFolder(["remote://abc/var"], "remote://abd/")).toBe(false);
    expect(isMoveWithinSameFolder(["remote://abc/"], "remote://abc/")).toBe(false);
  });
});
