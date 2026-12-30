import type { UndoableAction } from "../entities/undoable-action";
import { nameOf } from "../../../shared/locations";

function items(paths: string[]): string {
  return paths.length === 1 ? `“${nameOf(paths[0])}”` : `${paths.length} items`;
}

/** A short phrase that completes "Undo ..." and "Undid ...". */
export function describeAction(action: UndoableAction): string {
  switch (action.type) {
    case "rename":
      return `renaming “${nameOf(action.from)}”`;
    case "create":
      return `creating “${nameOf(action.path)}”`;
    case "trash":
      return `moving ${items(action.paths)} to the trash`;
    case "move":
      return `moving ${items(action.moves.map((move) => move.from))}`;
    case "copy":
      return `copying ${items(action.paths)}`;
  }
}
