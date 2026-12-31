import type { BrowsingSession } from "./browsing-session";

/** The folder a tab offers as a drop target. The trash and a folder that is not listed (disconnected, failed, loading) offer none. */
export function tabDropPathOf(
  session: Pick<BrowsingSession, "directoryBrowsingStore" | "trashViewStore">,
): string | null {
  if (session.trashViewStore.getState().isOpen) return null;
  return session.directoryBrowsingStore.getState().listing?.path ?? null;
}
