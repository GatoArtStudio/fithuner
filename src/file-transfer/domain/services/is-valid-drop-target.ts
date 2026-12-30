import { isInside } from "../../../shared/locations";

export function isValidDropTarget(draggedPaths: string[], targetPath: string): boolean {
  return draggedPaths.every((draggedPath) => !isInside(draggedPath, targetPath));
}
