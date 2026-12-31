import { describe, expect, it } from "vitest";
import { pageStep, targetIndexForKey } from "./selection-keys";

describe("pageStep", () => {
  it("moves by the visible rows minus one", () => {
    expect(pageStep(340, 34)).toBe(9);
  });

  it("moves by at least one row", () => {
    expect(pageStep(0, 34)).toBe(1);
    expect(pageStep(34, 34)).toBe(1);
  });
});

describe("targetIndexForKey", () => {
  it("moves down and up by one row, clamped to the list", () => {
    expect(targetIndexForKey("ArrowDown", 2, 5, 3)).toBe(3);
    expect(targetIndexForKey("ArrowDown", 4, 5, 3)).toBe(4);
    expect(targetIndexForKey("ArrowUp", 2, 5, 3)).toBe(1);
    expect(targetIndexForKey("ArrowUp", 0, 5, 3)).toBe(0);
  });

  it("starts from the first row when nothing is selected", () => {
    expect(targetIndexForKey("ArrowDown", -1, 5, 3)).toBe(0);
    expect(targetIndexForKey("ArrowUp", -1, 5, 3)).toBe(0);
  });

  it("jumps to the first and last rows", () => {
    expect(targetIndexForKey("Home", 3, 5, 3)).toBe(0);
    expect(targetIndexForKey("End", 1, 5, 3)).toBe(4);
  });

  it("moves by a page, clamped to the list", () => {
    expect(targetIndexForKey("PageDown", 1, 10, 3)).toBe(4);
    expect(targetIndexForKey("PageDown", 8, 10, 3)).toBe(9);
    expect(targetIndexForKey("PageUp", 4, 10, 3)).toBe(1);
    expect(targetIndexForKey("PageUp", 1, 10, 3)).toBe(0);
  });

  it("pages from the first row when nothing is selected", () => {
    expect(targetIndexForKey("PageDown", -1, 10, 3)).toBe(3);
  });

  it("returns null for keys that do not move the cursor and for an empty list", () => {
    expect(targetIndexForKey("Enter", 1, 5, 3)).toBeNull();
    expect(targetIndexForKey("ArrowDown", 0, 0, 3)).toBeNull();
  });
});
