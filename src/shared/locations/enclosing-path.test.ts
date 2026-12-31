import { describe, expect, it } from "vitest";
import { enclosingPathIn } from "./enclosing-path";

describe("enclosingPathIn", () => {
  it("finds the path itself and the folder that holds it", () => {
    const listed = new Set(["/home/docs"]);

    expect(enclosingPathIn(listed, "/home/docs")).toBe("/home/docs");
    expect(enclosingPathIn(listed, "/home/docs/q1/a.txt")).toBe("/home/docs");
  });

  it("finds nothing for a parent or a similar name", () => {
    const listed = new Set(["/home/docs"]);

    expect(enclosingPathIn(listed, "/home")).toBeNull();
    expect(enclosingPathIn(listed, "/home/docs2")).toBeNull();
  });

  it("works with Windows and server paths", () => {
    expect(enclosingPathIn(new Set(["C:\\"]), "C:\\photos\\a.jpg")).toBe("C:\\");
    expect(enclosingPathIn(new Set(["remote://abc/var"]), "remote://abc/var/www")).toBe("remote://abc/var");
  });
});
