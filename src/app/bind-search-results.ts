import type { EntryMove, FileOperationEvent } from "../file-operations";
import type { FinishedTransfer } from "../file-transfer";
import type { SearchStore } from "../folder-search";

/** What a finished change does to the results of an open search. */
export type SearchResultsChange =
  | { type: "removed"; paths: string[] }
  | { type: "moved"; moves: EntryMove[] }
  | { type: "reload" };

/** Permanent deletion and trashing remove results. A rename follows the result. Creating changes nothing listed. */
export function searchChangeOfOperation(event: FileOperationEvent): SearchResultsChange | null {
  switch (event.type) {
    case "renamed":
      return { type: "moved", moves: [{ from: event.from, to: event.to }] };
    case "trashed":
    case "deleted":
      return { type: "removed", paths: event.paths };
    case "created":
      return null;
  }
}

/** A copy changes nothing listed. A move follows the results it moved, or reloads when some of it is unaccounted for: replaced and merged entries are not listed as transferred. */
export function searchChangeOfTransfer({ request, result }: FinishedTransfer): SearchResultsChange | null {
  if (request.mode !== "move") return null;
  const movedFrom = new Set(result.transferred.map((entry) => entry.from));
  const isEverySourceMoved = request.sources.every((source) => movedFrom.has(source));
  if (isEverySourceMoved) return { type: "moved", moves: result.transferred };
  return { type: "reload" };
}

/** Applies the change to every open search. Closed searches have nothing listed to keep right. */
export function applySearchChange(searchStores: SearchStore[], change: SearchResultsChange) {
  for (const searchStore of searchStores) {
    const search = searchStore.getState();
    if (!search.isOpen) continue;
    if (change.type === "removed") search.removeResults(change.paths);
    else if (change.type === "moved") search.relocateResults(change.moves);
    else search.restart();
  }
}

interface RenameBinding {
  searchStore: SearchStore;
  renamingPath: () => string | null;
  cancelRename: () => void;
}

/** A rename ends when its row leaves the results: the search closed, restarted, changed its text, or the row was moved. */
export function bindRenameToSearchResults({ searchStore, renamingPath, cancelRename }: RenameBinding) {
  return searchStore.subscribe((state, previousState) => {
    const path = renamingPath();
    if (path === null) return;
    const wasListed = previousState.matches.some((match) => match.path === path);
    const isListed = state.matches.some((match) => match.path === path);
    if (wasListed && !isListed) cancelRename();
  });
}
