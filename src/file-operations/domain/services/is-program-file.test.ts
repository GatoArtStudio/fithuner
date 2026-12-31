import { describe, expect, it } from "vitest";
import { isProgramFile } from "./is-program-file";

describe("isProgramFile", () => {
  it.each(["setup.exe", "INSTALL.MSI", "tool.AppImage", "app.jar", "lib.dll", "photo.dmg", "pkg.deb", "x.desktop"])(
    "refuses %s on every system",
    (fileName) => {
      expect(isProgramFile(fileName, false)).toBe(true);
      expect(isProgramFile(fileName, true)).toBe(true);
    },
  );

  it.each(["run.bat", "install.ps1", "start.sh", "page.js", "tool.py", "script.rb"])(
    "refuses the script %s only where opening runs it",
    (fileName) => {
      expect(isProgramFile(fileName, true)).toBe(true);
    },
  );

  it.each(["run.bat", "start.sh", "page.js", "tool.py", "index.php", "notes.txt", "index.html"])(
    "opens %s on Linux and macOS, where it goes to an editor",
    (fileName) => {
      expect(isProgramFile(fileName, false)).toBe(false);
    },
  );

  it("ignores trailing dots and spaces that Windows also ignores", () => {
    expect(isProgramFile("setup.exe. ", false)).toBe(true);
    expect(isProgramFile("run.bat...", false)).toBe(false);
    expect(isProgramFile("run.bat...", true)).toBe(true);
  });

  it("looks at the last extension only", () => {
    expect(isProgramFile("backup.tar.sh", true)).toBe(true);
    expect(isProgramFile("script.sh.txt", true)).toBe(false);
  });

  it("treats a name that starts with a dot as having no extension", () => {
    expect(isProgramFile(".exe", true)).toBe(false);
    expect(isProgramFile("shell", true)).toBe(false);
  });
});
