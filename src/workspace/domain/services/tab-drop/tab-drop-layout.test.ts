import { describe, expect, it } from "vitest";
import { tabBarDragLayout, tabShiftPx } from "./tab-drop-layout";

const SLOT = 102;

describe("tabBarDragLayout", () => {
  it("opens no gap and closes no slot without a target", () => {
    expect(tabBarDragLayout(null, 1, "p1")).toEqual({ removedIndex: null, gapIndex: null });
  });

  it("opens the gap only in the bar the target points to", () => {
    const target = { type: "bar" as const, paneId: "p2", index: 1 };

    expect(tabBarDragLayout(target, 0, "p2")).toEqual({ removedIndex: 0, gapIndex: 1 });
    expect(tabBarDragLayout(target, 0, "p1")).toEqual({ removedIndex: 0, gapIndex: null });
  });
});

describe("tabShiftPx", () => {
  it("opens a gap for the tabs from the gap on, in a bar the tab does not leave", () => {
    const layout = { removedIndex: null, gapIndex: 1 };

    expect([0, 1, 2].map((index) => tabShiftPx(index, layout, SLOT))).toEqual([0, SLOT, SLOT]);
  });

  it("moves a tab left inside its bar: the tabs in between slide right", () => {
    const layout = { removedIndex: 2, gapIndex: 0 };

    expect([0, 1, 3].map((index) => tabShiftPx(index, layout, SLOT))).toEqual([SLOT, SLOT, 0]);
  });

  it("moves a tab right inside its bar: the tabs in between slide left", () => {
    const layout = { removedIndex: 0, gapIndex: 2 };

    expect([1, 2, 3].map((index) => tabShiftPx(index, layout, SLOT))).toEqual([-SLOT, -SLOT, 0]);
  });

  it("closes the slot of a tab that left, and gives no shift when nothing is open", () => {
    expect([0, 1, 2].map((index) => tabShiftPx(index, { removedIndex: 0, gapIndex: null }, SLOT))).toEqual([
      0,
      -SLOT,
      -SLOT,
    ]);
    expect([0, 1, 2].map((index) => tabShiftPx(index, { removedIndex: null, gapIndex: null }, SLOT))).toEqual([
      0, 0, 0,
    ]);
  });
});
