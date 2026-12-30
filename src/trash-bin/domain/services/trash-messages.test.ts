import { describe, expect, it } from "vitest";
import type { TrashedEntry } from "../entities/trashed-entry";
import { describePurgeConfirmation } from "./trash-messages";
import { selectListedIds } from "./listed-selection";

const entries: TrashedEntry[] = [
  { id: "a", name: "a.txt", originalPath: "/x/a.txt", originalParentPath: "/x", deletedAtMillis: null, kind: "file", sizeInBytes: 1 },
];

describe("describePurgeConfirmation", () => {
  it("names a single item", () => {
    expect(describePurgeConfirmation(["a"], entries)).toBe('"a.txt" will be deleted for good. This cannot be undone.');
  });

  it("counts several items", () => {
    expect(describePurgeConfirmation(["a", "b", "c"], entries)).toBe(
      "3 items will be deleted for good. This cannot be undone.",
    );
  });
});

describe("selectListedIds", () => {
  it("drops the selected ids that are no longer listed", () => {
    expect(selectListedIds(["a", "gone"], entries)).toEqual(["a"]);
  });
});
