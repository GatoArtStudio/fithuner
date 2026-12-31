import { describe, expect, it } from "vitest";
import { resolveDropMode } from "./resolve-drop-mode";

const NO_KEYS = { copyKey: false, moveKey: false };
const CTRL = { copyKey: true, moveKey: false };
const SHIFT = { copyKey: false, moveKey: true };

describe("resolveDropMode inside one system", () => {
  it("moves on the disk, and copies with Ctrl", () => {
    expect(resolveDropMode(["/home/ana/a.txt"], "/home/ana/docs", NO_KEYS)).toBe("move");
    expect(resolveDropMode(["/home/ana/a.txt"], "/home/ana/docs", CTRL)).toBe("copy");
    expect(resolveDropMode(["/home/ana/a.txt"], "/home/ana/docs", SHIFT)).toBe("move");
  });

  it("moves inside one server, and copies with Ctrl", () => {
    expect(resolveDropMode(["remote://abc/var/a.html"], "remote://abc/srv", NO_KEYS)).toBe("move");
    expect(resolveDropMode(["remote://abc/var/a.html"], "remote://abc/srv", CTRL)).toBe("copy");
  });
});

describe("resolveDropMode between different systems", () => {
  it("copies by default from the disk to a server and back", () => {
    expect(resolveDropMode(["/home/ana/a.txt"], "remote://abc/srv", NO_KEYS)).toBe("copy");
    expect(resolveDropMode(["remote://abc/srv/a.txt"], "/home/ana/docs", NO_KEYS)).toBe("copy");
  });

  it("moves with Shift", () => {
    expect(resolveDropMode(["/home/ana/a.txt"], "remote://abc/srv", SHIFT)).toBe("move");
    expect(resolveDropMode(["remote://abc/srv/a.txt"], "/home/ana/docs", SHIFT)).toBe("move");
  });

  it("copies between two servers by default, and moves with Shift", () => {
    expect(resolveDropMode(["remote://abc/srv/a.txt"], "remote://xyz/data", NO_KEYS)).toBe("copy");
    expect(resolveDropMode(["remote://abc/srv/a.txt"], "remote://xyz/data", SHIFT)).toBe("move");
  });

  it("copies when Ctrl and Shift are both held", () => {
    expect(resolveDropMode(["/home/ana/a.txt"], "remote://abc/srv", { copyKey: true, moveKey: true })).toBe("copy");
  });
});
