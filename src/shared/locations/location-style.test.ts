import { describe, expect, it } from "vitest";
import { locationStyleOf, separatorOf } from "./location-style";

describe("locationStyleOf", () => {
  it.each([
    ["/home/user", "posix"],
    ["/", "posix"],
    ["C:\\Users", "windows"],
    ["c:/Users", "windows"],
    ["\\\\server\\share", "windows"],
    ["remote://abc/", "remote"],
    ["remote://abc/var/www", "remote"],
  ])("styles %j as %s", (location, style) => {
    expect(locationStyleOf(location)).toBe(style);
  });

  it("does not take text that only looks like a remote location for one", () => {
    expect(locationStyleOf("remote:/abc")).toBe("posix");
    expect(locationStyleOf("remote://abc.def/")).toBe("posix");
  });
});

describe("separatorOf", () => {
  it("uses a backslash only for backslash text", () => {
    expect(separatorOf("C:\\Users")).toBe("\\");
    expect(separatorOf("/home")).toBe("/");
    expect(separatorOf("C:/Users\\x")).toBe("/");
    expect(separatorOf("remote://abc/a\\b")).toBe("/");
  });
});
