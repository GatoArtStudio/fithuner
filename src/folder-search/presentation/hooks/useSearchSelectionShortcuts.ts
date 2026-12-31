import { useEffect } from "react";
import { useSearch } from "../context/SearchContext";

const SELECT_ALL_KEY = "a";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable;
}

/** Ctrl+A selects every result, Ctrl+Shift+A inverts the selection. Typing in the search box keeps its own keys. */
export function useSearchSelectionShortcuts(isBlocked: boolean) {
  const selectAll = useSearch((state) => state.selectAll);
  const invertSelection = useSearch((state) => state.invertSelection);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isBlocked || event.defaultPrevented || isTypingTarget(event.target)) return;
      if (event.altKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() !== SELECT_ALL_KEY) return;

      if (event.shiftKey) invertSelection();
      else selectAll();
      event.preventDefault();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isBlocked, selectAll, invertSelection]);
}
