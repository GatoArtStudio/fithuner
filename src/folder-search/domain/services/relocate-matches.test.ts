import { describe, expect, it } from "vitest";
import type { SearchMatch } from "../entities/search";
import { destinationsOf, relativeFolderOf, relocateMatch, relocatedPathOf } from "./relocate-matches";

const result = (path: string): SearchMatch => ({
  path,
  name: path.split(/[\\/]/).pop() ?? path,
  relativeFolder: "",
  kind: "file",
  sizeInBytes: 1,
  modifiedAtMillis: null,
});

describe("relocatedPathOf", () => {
  it("moves the path itself and everything inside it", () => {
    const moves = destinationsOf([{ from: "/home/docs", to: "/home/archive" }]);

    expect(relocatedPathOf("/home/docs", moves)).toBe("/home/archive");
    expect(relocatedPathOf("/home/docs/q1/a.txt", moves)).toBe("/home/archive/q1/a.txt");
  });

  it("leaves a sibling that only shares the start of the name", () => {
    expect(relocatedPathOf("/home/docs2/a.txt", destinationsOf([{ from: "/home/docs", to: "/x" }]))).toBe("/home/docs2/a.txt");
  });

  it("handles Windows separators", () => {
    expect(relocatedPathOf("C:\\photos\\2024\\a.jpg", destinationsOf([{ from: "C:\\photos", to: "D:\\pics" }]))).toBe("D:\\pics\\2024\\a.jpg");
  });
});

describe("relativeFolderOf", () => {
  it("is empty at the root and names the folders below it", () => {
    expect(relativeFolderOf("/home/a.txt", "/home")).toBe("");
    expect(relativeFolderOf("/home/work/q1/a.txt", "/home")).toBe("work/q1");
    expect(relativeFolderOf("C:\\home\\work\\a.txt", "C:\\home")).toBe("work");
  });
});

describe("relocateMatch", () => {
  it("renames the name and the folder of a result", () => {
    const moved = relocateMatch(result("/home/docs/a.txt"), destinationsOf([{ from: "/home/docs/a.txt", to: "/home/docs/b.txt" }]), "/home");

    expect(moved).toMatchObject({ path: "/home/docs/b.txt", name: "b.txt", relativeFolder: "docs" });
  });

  it("drops a result that leaves the search root", () => {
    expect(relocateMatch(result("/home/a.txt"), destinationsOf([{ from: "/home/a.txt", to: "/tmp/a.txt" }]), "/home")).toBeNull();
  });

  it("returns the same result when no move touches it", () => {
    const match = result("/home/a.txt");

    expect(relocateMatch(match, destinationsOf([{ from: "/home/b.txt", to: "/home/c.txt" }]), "/home")).toBe(match);
  });
});
