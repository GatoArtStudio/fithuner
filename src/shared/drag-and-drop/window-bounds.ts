export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Thin, so folders and tabs next to the edge stay usable. A pointer pushed against a screen edge always reaches it. */
const EDGE_WIDTH_PX = 2;

export function isAtWindowEdge(point: Point, size: Size): boolean {
  return (
    point.x < EDGE_WIDTH_PX ||
    point.y < EDGE_WIDTH_PX ||
    point.x >= size.width - EDGE_WIDTH_PX ||
    point.y >= size.height - EDGE_WIDTH_PX
  );
}

export function isOutsideWindow(point: Point, size: Size): boolean {
  return point.x < 0 || point.y < 0 || point.x >= size.width || point.y >= size.height;
}
