import { describe, expect, it } from "vitest";
import { resolveTabDropTarget, sideAreas, type TabBarGeometry } from "./tab-drop-target";

const bar = (paneId: string, left: number, restingMiddles: number[], scrollOffset = 0): TabBarGeometry => ({
  paneId,
  left,
  right: left + 300,
  top: 0,
  bottom: 40,
  restingMiddles,
  scrollOffset,
});

const content = { left: 0, top: 40, right: 400, bottom: 300 };

describe("resolveTabDropTarget", () => {
  it("places the tab at the index whose middles are left of the pointer", () => {
    const bars = [bar("p1", 0, [50, 150, 250])];

    expect(resolveTabDropTarget({ x: 10, y: 20 }, bars, [])).toEqual({ type: "bar", paneId: "p1", index: 0 });
    expect(resolveTabDropTarget({ x: 120, y: 20 }, bars, [])).toEqual({ type: "bar", paneId: "p1", index: 1 });
    expect(resolveTabDropTarget({ x: 290, y: 20 }, bars, [])).toEqual({ type: "bar", paneId: "p1", index: 3 });
  });

  it("corrects the middles by how far the tab list has scrolled", () => {
    const bars = [bar("p1", 0, [50, 150, 250], 100)];

    expect(resolveTabDropTarget({ x: 40, y: 20 }, bars, [])).toEqual({ type: "bar", paneId: "p1", index: 1 });
    expect(resolveTabDropTarget({ x: 60, y: 20 }, bars, [])).toEqual({ type: "bar", paneId: "p1", index: 2 });
  });

  it("uses the bar of the other pane with its own index", () => {
    const bars = [bar("p1", 0, [50]), bar("p2", 400, [450, 550])];

    expect(resolveTabDropTarget({ x: 500, y: 20 }, bars, [])).toEqual({ type: "bar", paneId: "p2", index: 1 });
  });

  it("gives the side of a pane content by its halves", () => {
    const areas = sideAreas(content);

    expect(resolveTabDropTarget({ x: 100, y: 200 }, [], areas)).toEqual({ type: "side", side: "left" });
    expect(resolveTabDropTarget({ x: 300, y: 200 }, [], areas)).toEqual({ type: "side", side: "right" });
  });

  it("gives the other pane as a whole", () => {
    const areas = [{ rect: content, target: { type: "pane" as const, paneId: "p2" } }];

    expect(resolveTabDropTarget({ x: 10, y: 299 }, [], areas)).toEqual({ type: "pane", paneId: "p2" });
  });

  it("prefers a tab bar over an area below it", () => {
    const bars = [bar("p1", 0, [])];
    const areas = sideAreas({ left: 0, top: 0, right: 400, bottom: 300 });

    expect(resolveTabDropTarget({ x: 10, y: 20 }, bars, areas)).toEqual({ type: "bar", paneId: "p1", index: 0 });
  });

  it("gives no target outside every bar and area", () => {
    expect(resolveTabDropTarget({ x: 900, y: 900 }, [bar("p1", 0, [])], sideAreas(content))).toBeNull();
  });
});
