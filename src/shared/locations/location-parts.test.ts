import { describe, expect, it } from "vitest";
import { ancestorsOf, nameOf, parentFoldersOf, parentOf, trimTrailingSeparator } from "./location-parts";

describe("nameOf", () => {
  it.each([
    ["/home/user/docs", "docs"],
    ["/home/notes.txt", "notes.txt"],
    ["/", "/"],
    ["C:\\Users\\me\\notes.txt", "notes.txt"],
    ["C:\\", "C:"],
    ["C:\\Users\\me\\", "me"],
    ["\\\\server\\share\\dir", "dir"],
    ["", ""],
  ])("names %j as %j", (location, name) => {
    expect(nameOf(location)).toBe(name);
  });

  it("names a remote root by its connection id", () => {
    expect(nameOf("remote://abc/")).toBe("abc");
    expect(nameOf("remote://abc")).toBe("abc");
  });

  it("names a remote folder by its last segment and keeps backslashes in names", () => {
    expect(nameOf("remote://abc/var/www")).toBe("www");
    expect(nameOf("remote://abc/var/www/")).toBe("www");
    expect(nameOf("remote://abc/a\\b")).toBe("a\\b");
  });
});

describe("parentOf", () => {
  it("finds the posix parent and stops at the root", () => {
    expect(parentOf("/home/user/file.txt")).toBe("/home/user");
    expect(parentOf("/home")).toBe("/");
    expect(parentOf("/home/user/")).toBe("/home/user");
    expect(parentOf("/")).toBeNull();
  });

  it("keeps the drive root and the UNC root", () => {
    expect(parentOf("C:\\file.txt")).toBe("C:\\");
    expect(parentOf("C:\\Users\\me")).toBe("C:\\Users");
    expect(parentOf("\\\\server\\share\\file")).toBe("\\\\server\\share\\");
    expect(parentOf("C:\\")).toBeNull();
    expect(parentOf("\\\\server\\share\\")).toBeNull();
  });

  it("finds the parent of a windows path that uses forward slashes", () => {
    expect(parentOf("C:/Users/me")).toBe("C:/Users");
  });

  it("finds the parent of remote locations and stops at the remote root", () => {
    expect(parentOf("remote://abc/var/www")).toBe("remote://abc/var");
    expect(parentOf("remote://abc/var")).toBe("remote://abc/");
    expect(parentOf("remote://abc/")).toBeNull();
    expect(parentOf("remote://abc")).toBeNull();
  });

  it("keeps backslashes in remote names", () => {
    expect(parentOf("remote://abc/x/a\\b")).toBe("remote://abc/x");
  });
});

describe("trimTrailingSeparator", () => {
  it("removes trailing separators from folders", () => {
    expect(trimTrailingSeparator("/home/user/")).toBe("/home/user");
    expect(trimTrailingSeparator("C:\\Users\\me\\")).toBe("C:\\Users\\me");
  });

  it("keeps roots as they are", () => {
    expect(trimTrailingSeparator("/")).toBe("/");
    expect(trimTrailingSeparator("C:\\")).toBe("C:\\");
    expect(trimTrailingSeparator("remote://abc/")).toBe("remote://abc/");
  });

  it("gives a remote location one spelling", () => {
    expect(trimTrailingSeparator("remote://abc")).toBe("remote://abc/");
    expect(trimTrailingSeparator("remote://abc/var/")).toBe("remote://abc/var");
  });
});

describe("ancestorsOf", () => {
  it("lists a remote location from its root down", () => {
    expect(ancestorsOf("remote://abc/var/www/")).toEqual(["remote://abc/", "remote://abc/var", "remote://abc/var/www"]);
  });

  it("lists the root alone for a remote root", () => {
    expect(ancestorsOf("remote://abc")).toEqual(["remote://abc/"]);
  });
});

describe("parentFoldersOf", () => {
  it("lists each containing folder once", () => {
    expect(parentFoldersOf(["/home/ana/a.txt", "/home/ana/b.txt", "/home/c"])).toEqual(["/home/ana", "/home"]);
  });

  it("works for server paths and skips roots", () => {
    expect(parentFoldersOf(["remote://abc/var/www/a.html", "remote://abc/"])).toEqual(["remote://abc/var/www"]);
  });
});
