import { describe, expect, it } from "vitest";
import { isAtWindowEdge, isOutsideWindow } from "./window-bounds";

const size = { width: 1000, height: 600 };

describe("isOutsideWindow", () => {
  it.each([
    [{ x: 0, y: 0 }, false],
    [{ x: 999, y: 599 }, false],
    [{ x: 500.5, y: 300.5 }, false],
    [{ x: -1, y: 100 }, true],
    [{ x: 100, y: -0.5 }, true],
    [{ x: 1000, y: 100 }, true],
    [{ x: 100, y: 600 }, true],
    [{ x: 1500, y: 900 }, true],
  ])("point %j is outside: %s", (point, expected) => {
    expect(isOutsideWindow(point, size)).toBe(expected);
  });
});

describe("isAtWindowEdge", () => {
  it.each([
    [{ x: 500, y: 598 }, true],
    [{ x: 500, y: 597 }, false],
    [{ x: 1, y: 300 }, true],
    [{ x: 2, y: 300 }, false],
    [{ x: 998, y: 300 }, true],
    [{ x: 500, y: 0 }, true],
  ])("point %j is at the edge: %s", (point, expected) => {
    expect(isAtWindowEdge(point, size)).toBe(expected);
  });
});
