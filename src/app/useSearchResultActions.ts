import { useMemo } from "react";
import type { EntryReference } from "../file-operations";
import { useFileOperations } from "../file-operations";
import { parentOf } from "../shared/locations";
import type { BrowsingSession } from "./browsing-session";

export interface SearchResultActions {
  /** Opens a file, or navigates to a folder and closes the search. */
  open: (entry: EntryReference) => void;
  /** Closes the search and selects the result in the folder that holds it. */
  showInFolder: (entry: EntryReference) => void;
}

/** The actions of the results of one session, shared by the pane and the context menu. */
export function useSearchResultActions(session: BrowsingSession): SearchResultActions {
  const openEntry = useFileOperations((state) => state.openEntry);

  return useMemo(
    () => ({
      open: (entry) => {
        if (entry.kind === "file") {
          void openEntry(entry.path);
          return;
        }
        session.searchStore.getState().close();
        void session.navigationStore.getState().navigateTo(entry.path);
      },
      showInFolder: (entry) => {
        session.searchStore.getState().close();
        const folder = parentOf(entry.path) ?? entry.path;
        void session.navigationStore
          .getState()
          .navigateTo(folder)
          .then(() => session.directoryBrowsingStore.getState().selectOnly(entry.path));
      },
    }),
    [session, openEntry],
  );
}
