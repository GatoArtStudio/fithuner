import { describe, expect, it } from "vitest";
import {
  findEntryByName,
  nameOfPath,
  normalizeAbsolutePath,
  parentPathOf,
  pathStyleOf,
  unwrapTypedPath,
} from "./typed-path";

describe("unwrapTypedPath", () => {
  it("trims the text", () => {
    expect(unwrapTypedPath("  /home/user  ")).toBe("/home/user");
  });

  it("removes one pair of surrounding double or single quotes", () => {
    expect(unwrapTypedPath('"/home/my docs"')).toBe("/home/my docs");
    expect(unwrapTypedPath("'/home/my docs'")).toBe("/home/my docs");
  });

  it("keeps quotes that do not surround the whole text", () => {
    expect(unwrapTypedPath('"/home/a')).toBe('"/home/a');
    expect(unwrapTypedPath("\"/home/'x'\"")).toBe("/home/'x'");
  });

  it("decodes a file URL into a path", () => {
    expect(unwrapTypedPath("file:///home/user/My%20Docs")).toBe("/home/user/My Docs");
    expect(unwrapTypedPath("FILE:///C:/Users/me")).toBe("C:/Users/me");
  });

  it("keeps a file URL with a host as it is", () => {
    expect(unwrapTypedPath("file://server/share")).toBe("file://server/share");
  });

  it("keeps a broken percent escape as it is", () => {
    expect(unwrapTypedPath("file:///home/100%")).toBe("/home/100%");
  });
});

describe("pathStyleOf", () => {
  it("is Windows for drive and UNC text", () => {
    expect(pathStyleOf("C:\\Users", null)).toBe("windows");
    expect(pathStyleOf("c:/Users", null)).toBe("windows");
    expect(pathStyleOf("\\\\server\\share", null)).toBe("windows");
  });

  it("is Windows when the home folder is a Windows path", () => {
    expect(pathStyleOf("/home", "C:\\Users\\me")).toBe("windows");
  });

  it("is POSIX otherwise", () => {
    expect(pathStyleOf("/home/user", "/home/user")).toBe("posix");
    expect(pathStyleOf("/home/user", null)).toBe("posix");
  });
});

describe("normalizeAbsolutePath on POSIX", () => {
  it("removes repeated and trailing separators", () => {
    expect(normalizeAbsolutePath("//home///user/", "posix")).toBe("/home/user");
  });

  it("resolves . and ..", () => {
    expect(normalizeAbsolutePath("/home/./user/../other", "posix")).toBe("/home/other");
  });

  it("never goes above the root", () => {
    expect(normalizeAbsolutePath("/../../home", "posix")).toBe("/home");
    expect(normalizeAbsolutePath("/", "posix")).toBe("/");
  });

  it("returns null for text that is not absolute", () => {
    expect(normalizeAbsolutePath("home/user", "posix")).toBeNull();
    expect(normalizeAbsolutePath("", "posix")).toBeNull();
  });

  it("keeps backslashes, which are legal in POSIX names", () => {
    expect(normalizeAbsolutePath("/home/a\\b", "posix")).toBe("/home/a\\b");
  });
});

describe("normalizeAbsolutePath on Windows", () => {
  it("turns forward slashes into backslashes", () => {
    expect(normalizeAbsolutePath("C:/Users/me", "windows")).toBe("C:\\Users\\me");
  });

  it("upper-cases the drive letter", () => {
    expect(normalizeAbsolutePath("c:\\Users", "windows")).toBe("C:\\Users");
  });

  it("turns a bare drive into its root", () => {
    expect(normalizeAbsolutePath("d:", "windows")).toBe("D:\\");
    expect(normalizeAbsolutePath("D:\\", "windows")).toBe("D:\\");
  });

  it("removes repeated, trailing and dot parts and never goes above the drive root", () => {
    expect(normalizeAbsolutePath("C:\\\\Users\\.\\me\\..\\you\\", "windows")).toBe("C:\\Users\\you");
    expect(normalizeAbsolutePath("C:\\..\\..\\Windows", "windows")).toBe("C:\\Windows");
  });

  it("keeps the UNC root", () => {
    expect(normalizeAbsolutePath("\\\\server\\share\\dir\\..\\file", "windows")).toBe("\\\\server\\share\\file");
    expect(normalizeAbsolutePath("\\\\server\\share\\..\\..", "windows")).toBe("\\\\server\\share\\");
    expect(normalizeAbsolutePath("//server/share/docs", "windows")).toBe("\\\\server\\share\\docs");
  });

  it("returns null for a UNC path without a share and for text without a drive", () => {
    expect(normalizeAbsolutePath("\\\\server", "windows")).toBeNull();
    expect(normalizeAbsolutePath("\\Users", "windows")).toBeNull();
    expect(normalizeAbsolutePath("C:folder", "windows")).toBeNull();
  });
});

describe("parentPathOf", () => {
  it("finds the POSIX parent and stops at the root", () => {
    expect(parentPathOf("/home/user/file.txt", "posix")).toBe("/home/user");
    expect(parentPathOf("/home", "posix")).toBe("/");
    expect(parentPathOf("/", "posix")).toBeNull();
  });

  it("keeps the drive root and the UNC root", () => {
    expect(parentPathOf("C:\\file.txt", "windows")).toBe("C:\\");
    expect(parentPathOf("C:\\Users\\me", "windows")).toBe("C:\\Users");
    expect(parentPathOf("\\\\server\\share\\file", "windows")).toBe("\\\\server\\share\\");
    expect(parentPathOf("C:\\", "windows")).toBeNull();
  });
});

describe("nameOfPath", () => {
  it("returns the last name of a POSIX or Windows path", () => {
    expect(nameOfPath("/home/notes.txt", "posix")).toBe("notes.txt");
    expect(nameOfPath("C:\\Users\\notes.txt", "windows")).toBe("notes.txt");
    expect(nameOfPath("/", "posix")).toBe("");
  });
});

describe("findEntryByName", () => {
  const entries = [{ name: "Report.txt" }, { name: "report.txt" }];

  it("matches the exact name on POSIX", () => {
    expect(findEntryByName(entries, "report.txt", "posix")).toEqual({ name: "report.txt" });
    expect(findEntryByName(entries, "REPORT.TXT", "posix")).toBeUndefined();
  });

  it("prefers the exact name on Windows and falls back to a case-insensitive match", () => {
    expect(findEntryByName(entries, "Report.txt", "windows")).toEqual({ name: "Report.txt" });
    expect(findEntryByName([{ name: "Notes.md" }], "notes.MD", "windows")).toEqual({ name: "Notes.md" });
  });
});
