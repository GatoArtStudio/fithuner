import { describe, expect, it } from "vitest";
import { isInside } from "./is-inside";

describe("isInside", () => {
  it("is true for the folder itself and for anything below it", () => {
    expect(isInside("/home", "/home")).toBe(true);
    expect(isInside("/home", "/home/user/docs")).toBe(true);
    expect(isInside("C:\\photos", "C:\\photos\\2024")).toBe(true);
  });

  it("is false for a sibling that only shares the start of the name", () => {
    expect(isInside("/home/a", "/home/ab")).toBe(false);
    expect(isInside("C:\\photos", "C:\\photos2")).toBe(false);
  });

  it("works with trailing separators on either side", () => {
    expect(isInside("/home/", "/home/docs")).toBe(true);
    expect(isInside("/home", "/home/")).toBe(true);
  });

  it("is false for a parent folder", () => {
    expect(isInside("/home/docs", "/home")).toBe(false);
  });

  it("treats a remote root as containing its folders only", () => {
    expect(isInside("remote://abc/", "remote://abc/var/www")).toBe(true);
    expect(isInside("remote://abc/", "remote://abd/var")).toBe(false);
    expect(isInside("remote://abc/a", "remote://abc/ab")).toBe(false);
    expect(isInside("remote://abc/a", "remote://abc/a/b")).toBe(true);
  });

  it("never treats two connections as inside each other", () => {
    expect(isInside("remote://abc/", "remote://abc-x/")).toBe(false);
    expect(isInside("remote://abc-x/", "remote://abc/")).toBe(false);
  });
});
