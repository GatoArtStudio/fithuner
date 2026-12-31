import { describe, expect, it } from "vitest";
import { buildBreadcrumbs } from "./breadcrumbs";

describe("buildBreadcrumbs", () => {
  it("builds cumulative paths for a posix path", () => {
    expect(buildBreadcrumbs("/home/user/docs")).toEqual([
      { label: "/", path: "/" },
      { label: "home", path: "/home" },
      { label: "user", path: "/home/user" },
      { label: "docs", path: "/home/user/docs" },
    ]);
  });

  it("returns only the root for the posix root", () => {
    expect(buildBreadcrumbs("/")).toEqual([{ label: "/", path: "/" }]);
  });

  it("builds cumulative paths for a windows path", () => {
    expect(buildBreadcrumbs("C:\\Users\\me")).toEqual([
      { label: "C:", path: "C:\\" },
      { label: "Users", path: "C:\\Users" },
      { label: "me", path: "C:\\Users\\me" },
    ]);
  });

  it("returns only the drive for a windows drive root", () => {
    expect(buildBreadcrumbs("D:\\")).toEqual([{ label: "D:", path: "D:\\" }]);
  });
});

describe("buildBreadcrumbs for a remote location", () => {
  it("starts at the connection id and builds cumulative remote paths", () => {
    expect(buildBreadcrumbs("remote://abc/var/www")).toEqual([
      { label: "abc", path: "remote://abc/" },
      { label: "var", path: "remote://abc/var" },
      { label: "www", path: "remote://abc/var/www" },
    ]);
  });

  it("is only the connection id at the remote root", () => {
    expect(buildBreadcrumbs("remote://abc/")).toEqual([{ label: "abc", path: "remote://abc/" }]);
  });
});
