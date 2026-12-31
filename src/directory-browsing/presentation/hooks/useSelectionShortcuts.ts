import { useEffect, useMemo } from "react";
import { useDirectoryBrowsing } from "../context/DirectoryBrowsingContext";
import { useVisibleEntries } from "./useVisibleEntries";

const SELECT_ALL_KEY = "a";
const HIDDEN_FILES_KEY = "h";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable
  );
}

/**
 * Ctrl+A, Ctrl+Shift+A and Ctrl+H for the folder list. Ctrl+H is not Cmd+H, which hides the app on macOS.
 */
export function useSelectionShortcuts(isBlocked: boolean) {
  const visibleEntries = useVisibleEntries();
  const visiblePaths = useMemo(() => visibleEntries.map((entry) => entry.path), [visibleEntries]);
  const selectAll = useDirectoryBrowsing((state) => state.selectAll);
  const invertSelection = useDirectoryBrowsing((state) => state.invertSelection);
  const toggleShowHidden = useDirectoryBrowsing((state) => state.toggleShowHidden);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isBlocked || event.defaultPrevented || isTypingTarget(event.target)) return;
      if (event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === SELECT_ALL_KEY && (event.ctrlKey || event.metaKey)) {
        if (event.shiftKey) invertSelection(visiblePaths);
        else selectAll(visiblePaths);
      } else if (key === HIDDEN_FILES_KEY && event.ctrlKey && !event.metaKey && !event.shiftKey) {
        toggleShowHidden();
      } else {
        return;
      }
      event.preventDefault();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isBlocked, visiblePaths, selectAll, invertSelection, toggleShowHidden]);
}
