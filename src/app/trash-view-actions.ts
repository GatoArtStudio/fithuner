import type { TrashStore } from "../trash-bin";
import type { BrowsingSession } from "./browsing-session";

/** Shows the trash in a session: the search and the folder selection belong to the folder it leaves. */
export function openTrashView(session: BrowsingSession, trashStore: TrashStore): Promise<void> {
  session.searchStore.getState().close();
  session.directoryBrowsingStore.getState().clearSelection();
  session.trashViewStore.getState().open();
  return trashStore.getState().load();
}

export function isTrashShownIn(session: BrowsingSession): boolean {
  return session.trashViewStore.getState().isOpen;
}
