import type { PaneSide } from "../workspace-operations";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type TabDropTarget =
  | { type: "bar"; paneId: string; index: number }
  | { type: "side"; side: PaneSide }
  | { type: "pane"; paneId: string };

/** A tab bar as measured when the drag starts. `restingMiddles` are the x centers of its tabs at rest, without the dragged one. */
export interface TabBarGeometry extends Rect {
  paneId: string;
  restingMiddles: number[];
  /** How far the tab list has scrolled since the drag started, in pixels. */
  scrollOffset: number;
}

/** An area below a tab bar that takes a drop, with the target a drop there means. */
export interface DropArea {
  rect: Rect;
  target: TabDropTarget;
}

function contains(rect: Rect, point: Point): boolean {
  return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
}

/**
 * The bar wins over the areas below it. Over a bar the index counts the tabs whose middle is left of the pointer,
 * measured at rest so the gap does not flicker while the other tabs slide.
 */
export function resolveTabDropTarget(
  point: Point,
  bars: readonly TabBarGeometry[],
  areas: readonly DropArea[],
): TabDropTarget | null {
  const bar = bars.find((candidate) => contains(candidate, point));
  if (bar) {
    const index = bar.restingMiddles.filter((middle) => middle - bar.scrollOffset < point.x).length;
    return { type: "bar", paneId: bar.paneId, index };
  }
  return areas.find((area) => contains(area.rect, point))?.target ?? null;
}

/** The two halves of a pane content area, the left and the right side of a split. */
export function sideAreas(content: Rect): DropArea[] {
  const middleX = (content.left + content.right) / 2;
  return [
    { rect: { ...content, right: middleX }, target: { type: "side", side: "left" } },
    { rect: { ...content, left: middleX }, target: { type: "side", side: "right" } },
  ];
}

export function isSameTarget(a: TabDropTarget | null, b: TabDropTarget | null): boolean {
  if (a === null || b === null) return a === b;
  switch (a.type) {
    case "bar":
      return b.type === "bar" && a.paneId === b.paneId && a.index === b.index;
    case "side":
      return b.type === "side" && a.side === b.side;
    case "pane":
      return b.type === "pane" && a.paneId === b.paneId;
  }
}
