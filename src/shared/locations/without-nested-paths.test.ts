import { describe, expect, it } from "vitest";
import { withoutNestedPaths } from "./without-nested-paths";

describe("withoutNestedPaths", () => {
  it("keeps only the outer folder when a file inside it is also listed", () => {
    expect(withoutNestedPaths(["/home/docs/a.txt", "/home/docs", "/home/music"])).toEqual(["/home/docs", "/home/music"]);
  });

  it("keeps a sibling that only shares the start of the name", () => {
    expect(withoutNestedPaths(["/home/a", "/home/ab"])).toEqual(["/home/a", "/home/ab"]);
  });

  it("handles Windows separators", () => {
    expect(withoutNestedPaths(["C:\\photos\\2024\\a.jpg", "C:\\photos"])).toEqual(["C:\\photos"]);
    expect(withoutNestedPaths(["C:\\photos2", "C:\\photos"])).toEqual(["C:\\photos2", "C:\\photos"]);
  });

  it("keeps the order of the paths", () => {
    expect(withoutNestedPaths(["/z", "/a/x", "/m", "/a"])).toEqual(["/z", "/m", "/a"]);
  });

  it("returns an empty list for an empty selection", () => {
    expect(withoutNestedPaths([])).toEqual([]);
  });
});

describe("withoutNestedPaths with many paths", () => {
  it("keeps every sibling of a large selection", () => {
    const paths = Array.from({ length: 10_000 }, (_, index) => `/home/photos/${index}.jpg`);

    expect(withoutNestedPaths(paths)).toHaveLength(10_000);
  });
});
