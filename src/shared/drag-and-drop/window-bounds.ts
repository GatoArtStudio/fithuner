export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export function isOutsideWindow(point: Point, size: Size): boolean {
  return point.x < 0 || point.y < 0 || point.x >= size.width || point.y >= size.height;
}
