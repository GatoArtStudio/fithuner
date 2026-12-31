import type { PreviewGateway } from "../file-preview";
import { connectionIdOf } from "../shared/locations";
import type { BrowsingSession } from "./browsing-session";

function isNotConnected(failure: unknown): boolean {
  return typeof failure === "object" && failure !== null && "kind" in failure && failure.kind === "notConnected";
}

/** Reports the path of a server request that found the connection gone, so its tabs show as disconnected. */
export function withConnectionLossReported(gateway: PreviewGateway, onNotConnected: (path: string) => void): PreviewGateway {
  const reportingLoss = <Value>(path: string, request: Promise<Value>): Promise<Value> =>
    request.catch((failure: unknown) => {
      if (isNotConnected(failure)) onNotConnected(path);
      throw failure;
    });
  return {
    ...gateway,
    readText: (path, maxBytes) => reportingLoss(path, gateway.readText(path, maxBytes)),
    readImage: (path) => reportingLoss(path, gateway.readImage(path)),
  };
}

/** Marks every tab that shows a folder of the given server as disconnected, so no file action can reach it. */
export function markConnectionTabsDisconnected(sessions: Record<string, BrowsingSession>, connectionId: string) {
  for (const session of Object.values(sessions)) {
    const directory = session.directoryBrowsingStore.getState();
    const location = directory.listing?.path;
    if (location !== undefined && connectionIdOf(location) === connectionId) directory.markDisconnected(location);
  }
}

/** Loads the tabs that were waiting for a server, now that it is open. */
export function reopenConnectionTabs(sessions: Record<string, BrowsingSession>, connectionId: string) {
  for (const session of Object.values(sessions)) {
    const directory = session.directoryBrowsingStore.getState();
    const waitingPath = directory.disconnectedPath;
    if (waitingPath !== null && connectionIdOf(waitingPath) === connectionId) void directory.openDirectory(waitingPath);
  }
}
