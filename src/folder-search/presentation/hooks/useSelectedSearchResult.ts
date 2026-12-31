import { useMemo } from "react";
import type { SearchMatch } from "../../domain/entities/search";
import { useSearch } from "../context/SearchContext";

/** The result Enter and the preview act on: the last one selected, or else the first match, which is only a suggestion. */
export function useSelectedSearchResult(): SearchMatch | null {
  const matches = useSearch((state) => state.matches);
  const selectedPaths = useSearch((state) => state.selectedPaths);
  return useMemo(() => {
    const cursorPath = selectedPaths[selectedPaths.length - 1];
    return matches.find((found) => found.path === cursorPath) ?? matches[0] ?? null;
  }, [matches, selectedPaths]);
}
