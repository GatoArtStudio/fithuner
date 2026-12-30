import { describe, expect, it } from "vitest";
import { isValidDropTarget } from "./is-valid-drop-target";

describe("isValidDropTarget", () => {
  it("accepts unrelated folders", () => {
    expect(isValidDropTarget(["/home/a.txt", "/home/photos"], "/home/docs")).toBe(true);
  });

  it("rejects dropping an entry onto itself", () => {
    expect(isValidDropTarget(["/home/photos"], "/home/photos")).toBe(false);
  });

  it("rejects dropping a folder into its own descendants", () => {
    expect(isValidDropTarget(["/home/photos"], "/home/photos/2024")).toBe(false);
    expect(isValidDropTarget(["C:\\photos"], "C:\\photos\\2024")).toBe(false);
  });

  it("does not confuse folders that only share a name prefix", () => {
    expect(isValidDropTarget(["/home/photos"], "/home/photos-backup")).toBe(true);
  });
});

describe("isValidDropTarget for remote locations", () => {
  it("rejects a folder dropped into itself or into a folder below it", () => {
    expect(isValidDropTarget(["remote://abc/var"], "remote://abc/var")).toBe(false);
    expect(isValidDropTarget(["remote://abc/var"], "remote://abc/var/www")).toBe(false);
    expect(isValidDropTarget(["remote://abc/"], "remote://abc/var")).toBe(false);
  });

  it("accepts a sibling that only shares the start of the name, and another connection", () => {
    expect(isValidDropTarget(["remote://abc/a"], "remote://abc/ab")).toBe(true);
    expect(isValidDropTarget(["remote://abc/"], "remote://abd/var")).toBe(true);
    expect(isValidDropTarget(["remote://abc-x/"], "remote://abc/var")).toBe(true);
  });
});
