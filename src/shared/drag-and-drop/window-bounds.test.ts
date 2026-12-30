import { describe, expect, it } from "vitest";
import { isOutsideWindow } from "./window-bounds";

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
