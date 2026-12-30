import { connectionIdOf, isRemoteLocationOrNull } from "../shared/locations";
import { selectTabLocation } from "../directory-browsing";
import type { BrowsingSession } from "./browsing-session";

export const SERVER_OPEN_UNAVAILABLE_MESSAGE = "Opening files from servers is not available yet";

/** Marks every tab that shows a folder of the given server as disconnected, so no file action can reach it. */
export function markConnectionTabsDisconnected(sessions: Record<string, BrowsingSession>, connectionId: string) {
  for (const session of Object.values(sessions)) {
    const directory = session.directoryBrowsingStore.getState();
    const location = directory.listing?.path;
    if (location !== undefined && connectionIdOf(location) === connectionId) directory.markDisconnected(location);
  }
}

export function isServerLocationShownIn(session: BrowsingSession): boolean {
  return isRemoteLocationOrNull(selectTabLocation(session.directoryBrowsingStore.getState()));
}


/** Loads the tabs that were waiting for a server, now that it is open. */
export function reopenConnectionTabs(sessions: Record<string, BrowsingSession>, connectionId: string) {
  for (const session of Object.values(sessions)) {
    const directory = session.directoryBrowsingStore.getState();
    const waitingPath = directory.disconnectedPath;
    if (waitingPath !== null && connectionIdOf(waitingPath) === connectionId) void directory.openDirectory(waitingPath);
  }
}
