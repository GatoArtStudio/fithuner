import { useSearch } from "../context/SearchContext";
import styles from "./SearchStatusBar.module.css";

/** Counts the results and the selection of the search, never of the folder underneath. */
export function SearchStatusBar() {
  const resultCount = useSearch((state) => state.matches.length);
  const selectedCount = useSearch((state) => state.selectedPaths.length);

  return (
    <footer className={styles.statusBar}>
      <span>{resultCount === 1 ? "1 result" : `${resultCount} results`}</span>
      {selectedCount > 0 && <span>{selectedCount} selected</span>}
    </footer>
  );
}
