import { isRemoteLocation } from "../../shared/locations";
import type { FileOperationsGateway } from "./ports/file-operations-gateway";

export const SERVER_TRASH_UNSUPPORTED_MESSAGE = "Files on a server cannot be moved to the trash";

/**
 * The one place that keeps server paths away from the trash. Every store that can trash files gets the gateway through it.
 */
export function withoutServerTrash(gateway: FileOperationsGateway): FileOperationsGateway {
  return {
    ...gateway,
    trashEntries: (paths) => {
      if (paths.some(isRemoteLocation)) {
        return Promise.reject({ kind: "unsupported", message: SERVER_TRASH_UNSUPPORTED_MESSAGE });
      }
      return gateway.trashEntries(paths);
    },
  };
}
