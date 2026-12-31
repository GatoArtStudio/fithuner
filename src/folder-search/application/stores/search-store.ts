import { createStore, type StoreApi } from "zustand/vanilla";
import type { EntryMove } from "../../../file-operations";
import { enclosingPathIn, trimTrailingSeparator } from "../../../shared/locations";
import {
  clear,
  extendTo,
  invert,
  retainListed,
  selectAll as selectEveryId,
  selectOne,
  toggle,
  type SelectionState,
} from "../../../shared/selection";
import { destinationsOf, relocateMatch, relocatedPathOf } from "../../domain/services/relocate-matches";
import type {
  SearchError,
  SearchEvent,
  SearchKindFilter,
  SearchMatch,
  SearchStatus,
} from "../../domain/entities/search";
import type { SearchGateway } from "../ports/search-gateway";

export interface SearchState {
  isOpen: boolean;
  text: string;
  kindFilter: SearchKindFilter;
  includeHidden: boolean;
  status: SearchStatus;
  matches: SearchMatch[];
  /** Selected result paths in the order they were picked. The last one is the cursor. Nothing is selected by default. */
  selectedPaths: string[];
  /** Where a range selection starts. Null when there is none. */
  selectionAnchor: string | null;
  open: (initialText?: string) => void;
  close: () => void;
  setText: (text: string) => void;
  setKindFilter: (kindFilter: SearchKindFilter) => void;
  toggleIncludeHidden: () => void;
  /** Runs the same search again, so results created, moved or restored elsewhere show up. */
  restart: () => void;
  selectOnly: (path: string) => void;
  toggleSelection: (path: string) => void;
  extendSelectionTo: (path: string, isAdditive: boolean) => void;
  selectAll: () => void;
  invertSelection: () => void;
  clearSelection: () => void;
  moveSelection: (delta: number) => void;
  /** Drops the results at these paths and everything inside them. */
  removeResults: (paths: string[]) => void;
  /** Follows files and folders that were moved or renamed, and drops those that left the search folder. */
  relocateResults: (moves: EntryMove[]) => void;
  handleEvent: (event: SearchEvent) => void;
}

export type SearchStore = StoreApi<SearchState>;

export interface SearchDependencies {
  gateway: SearchGateway;
  currentDirectoryPath: () => string | null;
  debounceMillis?: number;
}

function toSearchError(failure: unknown): SearchError {
  if (typeof failure === "object" && failure !== null && "kind" in failure && "message" in failure) {
    return failure as SearchError;
  }
  return { kind: "unexpected", message: "The search could not be started" };
}

function selectionOf(state: Pick<SearchState, "selectedPaths" | "selectionAnchor">): SelectionState {
  return { selected: state.selectedPaths, anchor: state.selectionAnchor };
}

function pathsOf(matches: SearchMatch[]): string[] {
  return matches.map((match) => match.path);
}

export function createSearchStore({
  gateway,
  currentDirectoryPath,
  debounceMillis = 200,
}: SearchDependencies): SearchStore {
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let activeSearchId: string | null = null;
  let requestSerial = 0;
  let eventsBeforeId: SearchEvent[] = [];
  /** The folder the running search looks in. */
  let searchRoot: string | null = null;
  /** Paths removed or moved away during this search. A late batch must not bring them back. */
  let gonePaths = new Set<string>();

  return createStore<SearchState>((set, get) => {
    function cancelRunning() {
      clearTimeout(debounceTimer);
      requestSerial++;
      eventsBeforeId = [];
      if (activeSearchId !== null) void gateway.cancelSearch(activeSearchId);
      activeSearchId = null;
    }

    function isGone(path: string): boolean {
      return enclosingPathIn(gonePaths, path) !== null;
    }

    function setSelection(selection: SelectionState) {
      set({ selectedPaths: selection.selected, selectionAnchor: selection.anchor });
    }

    function updateSelection(transform: (selection: SelectionState) => SelectionState) {
      const current = selectionOf(get());
      const next = transform(current);
      if (next !== current) setSelection(next);
    }

    function appendNewMatches(incoming: SearchMatch[]) {
      const known = new Set(pathsOf(get().matches));
      const fresh: SearchMatch[] = [];
      for (const match of incoming) {
        if (known.has(match.path) || isGone(match.path)) continue;
        known.add(match.path);
        fresh.push(match);
      }
      if (fresh.length > 0) set(({ matches }) => ({ matches: [...matches, ...fresh] }));
    }

    function applyEvent(event: SearchEvent) {
      if (event.type === "matches") {
        appendNewMatches(event.matches);
      } else if (event.error) {
        set({ status: { type: "error", error: event.error } });
      } else if (!event.summary.wasCancelled) {
        set({ status: { type: "done", summary: event.summary } });
      }
    }

    async function startSearch() {
      cancelRunning();
      const { text, includeHidden, kindFilter } = get();
      const root = currentDirectoryPath();
      searchRoot = root;
      gonePaths = new Set();
      if (text.trim() === "" || root === null) {
        set({ status: { type: "idle" }, matches: [], selectedPaths: [], selectionAnchor: null });
        return;
      }
      set({ status: { type: "searching" }, matches: [], selectedPaths: [], selectionAnchor: null });
      const serial = requestSerial;
      let searchId: string;
      try {
        searchId = await gateway.startSearch({ root, text, includeHidden, kindFilter });
      } catch (failure) {
        if (serial === requestSerial) set({ status: { type: "error", error: toSearchError(failure) } });
        return;
      }
      if (serial !== requestSerial) {
        void gateway.cancelSearch(searchId);
        return;
      }
      activeSearchId = searchId;
      const early = eventsBeforeId.filter((event) => event.searchId === searchId);
      eventsBeforeId = [];
      early.forEach(applyEvent);
    }

    return {
      isOpen: false,
      text: "",
      kindFilter: "all",
      includeHidden: false,
      status: { type: "idle" },
      matches: [],
      selectedPaths: [],
      selectionAnchor: null,
      open: (initialText) => {
        set({ isOpen: true });
        if (initialText !== undefined) {
          set({ text: initialText });
          void startSearch();
        }
      },
      close: () => {
        cancelRunning();
        searchRoot = null;
        gonePaths = new Set();
        set({
          isOpen: false,
          text: "",
          status: { type: "idle" },
          matches: [],
          selectedPaths: [],
          selectionAnchor: null,
        });
      },
      setText: (text) => {
        set({ text });
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => void startSearch(), debounceMillis);
      },
      setKindFilter: (kindFilter) => {
        set({ kindFilter });
        void startSearch();
      },
      toggleIncludeHidden: () => {
        set(({ includeHidden }) => ({ includeHidden: !includeHidden }));
        void startSearch();
      },
      restart: () => {
        if (get().isOpen) void startSearch();
      },

      selectOnly: (path) => {
        if (get().matches.some((match) => match.path === path)) updateSelection((selection) => selectOne(selection, path));
      },
      toggleSelection: (path) => {
        if (get().matches.some((match) => match.path === path)) updateSelection((selection) => toggle(selection, path));
      },
      extendSelectionTo: (path, isAdditive) => {
        updateSelection((selection) => extendTo(selection, pathsOf(get().matches), path, isAdditive));
      },
      selectAll: () => {
        updateSelection((selection) => selectEveryId(selection, pathsOf(get().matches)));
      },
      invertSelection: () => {
        updateSelection((selection) => invert(selection, pathsOf(get().matches)));
      },
      clearSelection: () => {
        updateSelection(clear);
      },
      moveSelection: (delta) => {
        const { matches, selectedPaths } = get();
        if (matches.length === 0) return;
        const cursorPath = selectedPaths[selectedPaths.length - 1];
        // Without a selection the first match is the one shown, so a step starts from it.
        const currentIndex = Math.max(0, matches.findIndex((found) => found.path === cursorPath));
        const nextIndex = Math.min(matches.length - 1, Math.max(0, currentIndex + delta));
        updateSelection((selection) => selectOne(selection, matches[nextIndex].path));
      },

      removeResults: (paths) => {
        const removed = new Set(paths.map(trimTrailingSeparator));
        removed.forEach((path) => gonePaths.add(path));
        const remaining = get().matches.filter((match) => enclosingPathIn(removed, match.path) === null);
        set({ matches: remaining });
        updateSelection((selection) => retainListed(selection, new Set(pathsOf(remaining))));
      },

      relocateResults: (moves) => {
        const root = searchRoot;
        if (root === null || moves.length === 0) return;
        const destinations = destinationsOf(moves);
        for (const movedPath of destinations.keys()) gonePaths.add(movedPath);
        const relocated = get().matches.flatMap((match) => {
          const moved = relocateMatch(match, destinations, root);
          return moved === null ? [] : [moved];
        });
        set({ matches: relocated });
        updateSelection((selection) => {
          const movedSelection = {
            selected: selection.selected.map((path) => relocatedPathOf(path, destinations)),
            anchor: selection.anchor === null ? null : relocatedPathOf(selection.anchor, destinations),
          };
          return retainListed(movedSelection, new Set(pathsOf(relocated)));
        });
      },

      handleEvent: (event) => {
        if (activeSearchId === null) {
          if (get().status.type === "searching") eventsBeforeId.push(event);
          return;
        }
        if (event.searchId === activeSearchId) applyEvent(event);
      },
    };
  });
}
