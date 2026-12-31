import { isRemoteLocation } from "../shared/locations";
import type { FileOperationEvent } from "../file-operations";
import type { FinishedTransfer } from "../file-transfer";
import type { UndoableAction } from "../undo-history";

function operationPaths(event: FileOperationEvent): string[] {
  switch (event.type) {
    case "renamed":
      return [event.from, event.to];
    case "created":
      return [event.path];
    case "trashed":
    case "deleted":
      return event.paths;
  }
}

/** Operations on a server are never undone: there is no trash there, and they would break the history of local files. */
export function undoActionFromOperation(event: FileOperationEvent): UndoableAction | null {
  if (operationPaths(event).some(isRemoteLocation)) return null;
  switch (event.type) {
    case "renamed":
      return { type: "rename", from: event.from, to: event.to };
    case "created":
      return { type: "create", path: event.path };
    case "trashed":
      return { type: "trash", paths: event.paths };
    case "deleted":
      return null;
  }
}

/** Only entries the transfer newly created can be undone; replacements and merges never are. Transfers from or to a server are not undone. */
export function undoActionFromTransfer({ request, result }: FinishedTransfer): UndoableAction | null {
  if (result.error || result.transferred.length === 0) return null;
  if (request.sources.some(isRemoteLocation) || isRemoteLocation(request.destinationDirectory)) return null;
  if (request.mode === "move") return { type: "move", moves: result.transferred };
  return { type: "copy", paths: result.transferred.map((entry) => entry.to) };
}
