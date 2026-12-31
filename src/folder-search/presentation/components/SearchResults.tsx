import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { formatFileSize, formatModifiedDate } from "../../../directory-browsing";
import { useDragSource } from "../../../shared/drag-and-drop/useDragSource";
import { Icon } from "../../../shared/icons/Icon";
import { withoutNestedPaths } from "../../../shared/locations";
import { pageStep, shouldFollowCursor, targetIndexForKey } from "../../../shared/selection";
import type { SearchMatch } from "../../domain/entities/search";
import { useSearch } from "../context/SearchContext";
import { HighlightedName } from "./HighlightedName";
import styles from "./SearchResults.module.css";

const ROW_HEIGHT = 38;

export interface SearchResultsHandle {
  focus: () => void;
}

export interface SearchContextMenuPosition {
  x: number;
  y: number;
}

interface SearchResultsProps {
  onOpenMatch: (match: SearchMatch) => void;
  onShowInFolder: (match: SearchMatch) => void;
  onQuickLook?: (match: SearchMatch) => void;
  onContextMenu: (match: SearchMatch, position: SearchContextMenuPosition) => void;
  renderNameEditor?: (match: SearchMatch) => ReactNode;
  isMatchDimmed?: (match: SearchMatch) => boolean;
}

export const SearchResults = forwardRef<SearchResultsHandle, SearchResultsProps>(function SearchResults(
  { onOpenMatch, onShowInFolder, onQuickLook, onContextMenu, renderNameEditor, isMatchDimmed },
  ref,
) {
  const matches = useSearch((state) => state.matches);
  const text = useSearch((state) => state.text);
  const selectedPaths = useSearch((state) => state.selectedPaths);
  const isCursorFollowed = useSearch((state) =>
    shouldFollowCursor({ selected: state.selectedPaths, anchor: state.selectionAnchor }),
  );
  const status = useSearch((state) => state.status);
  const selectOnly = useSearch((state) => state.selectOnly);
  const toggleSelection = useSearch((state) => state.toggleSelection);
  const extendSelectionTo = useSearch((state) => state.extendSelectionTo);
  const clearSelection = useSearch((state) => state.clearSelection);
  const close = useSearch((state) => state.close);
  const beginDrag = useDragSource();
  const scrollRef = useRef<HTMLDivElement>(null);

  const selectedPathSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const cursorPath = selectedPaths[selectedPaths.length - 1];
  const cursorIndex = matches.findIndex((found) => found.path === cursorPath);
  const cursorMatch = cursorIndex === -1 ? undefined : matches[cursorIndex];

  useImperativeHandle(ref, () => ({
    focus: () => {
      if (selectedPaths.length === 0 && matches.length > 0) selectOnly(matches[0].path);
      scrollRef.current?.focus();
    },
  }));

  const virtualizer = useVirtualizer({
    count: matches.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  useEffect(() => {
    if (!cursorPath || !isCursorFollowed || cursorIndex === -1) return;
    virtualizer.scrollToIndex(cursorIndex);
  }, [cursorPath, cursorIndex, isCursorFollowed, virtualizer]);

  function handleRowPointerDown(event: PointerEvent, found: SearchMatch) {
    const isPartOfSelection = selectedPathSet.has(found.path);
    beginDrag(event, {
      paths: isPartOfSelection ? withoutNestedPaths(selectedPaths) : [found.path],
      label: found.name,
    });
    // Shift is left for the click, which extends the range from the anchor; selecting here would move the anchor first.
    if (!isPartOfSelection && !event.ctrlKey && !event.metaKey && !event.shiftKey) selectOnly(found.path);
  }

  function handleRowMouseDown(event: MouseEvent) {
    if (!event.shiftKey || event.target instanceof HTMLInputElement) return;
    // Stops the browser from selecting the text between the anchor and the clicked row.
    event.preventDefault();
    scrollRef.current?.focus({ preventScroll: true });
  }

  function handleRowClick(event: MouseEvent, found: SearchMatch) {
    if (event.shiftKey) extendSelectionTo(found.path, event.ctrlKey || event.metaKey);
    else if (event.ctrlKey || event.metaKey) toggleSelection(found.path);
    else selectOnly(found.path);
  }

  function handleRowContextMenu(event: MouseEvent, found: SearchMatch) {
    event.preventDefault();
    event.stopPropagation();
    if (!selectedPathSet.has(found.path)) selectOnly(found.path);
    onContextMenu(found, { x: event.clientX, y: event.clientY });
  }

  /** Shift keeps the anchor and selects the range to the new cursor; without Shift the cursor is the only selection. */
  function moveCursorTo(path: string, event: KeyboardEvent) {
    if (event.shiftKey) extendSelectionTo(path, event.ctrlKey || event.metaKey);
    else selectOnly(path);
  }

  function openContextMenuFromKeyboard() {
    const bounds = scrollRef.current?.getBoundingClientRect();
    if (cursorMatch) onContextMenu(cursorMatch, { x: (bounds?.left ?? 0) + 48, y: (bounds?.top ?? 0) + 48 });
  }

  function handleKeyDown(event: KeyboardEvent) {
    const targetIndex = targetIndexForKey(
      event.key,
      cursorIndex,
      matches.length,
      pageStep(scrollRef.current?.clientHeight ?? 0, ROW_HEIGHT),
    );
    if (targetIndex !== null) {
      moveCursorTo(matches[targetIndex].path, event);
      event.preventDefault();
      return;
    }

    switch (event.key) {
      case "Enter":
        if (!cursorMatch) return;
        if (event.ctrlKey || event.metaKey) onShowInFolder(cursorMatch);
        else onOpenMatch(cursorMatch);
        break;
      case "ContextMenu":
        openContextMenuFromKeyboard();
        break;
      case "F10":
        if (!event.shiftKey) return;
        openContextMenuFromKeyboard();
        break;
      case " ":
        if (!cursorMatch || !onQuickLook) return;
        onQuickLook(cursorMatch);
        break;
      case "Escape":
        if (selectedPaths.length > 0) clearSelection();
        else close();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <div className={styles.container}>
      <div className={styles.header} role="row">
        <span>Name</span>
        <span>Folder</span>
        <span>Size</span>
        <span>Modified</span>
      </div>
      <div
        ref={scrollRef}
        className={styles.scrollArea}
        role="listbox"
        aria-multiselectable="true"
        aria-label="Search results"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onClick={(event) => {
          if (event.target === event.currentTarget) clearSelection();
        }}
        onContextMenu={(event) => event.preventDefault()}
      >
        {matches.length === 0 && status.type !== "searching" && (
          <p className={styles.empty}>{text.trim() === "" ? "Results appear here as you type" : "Nothing found"}</p>
        )}
        <div className={styles.rows} style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const found = matches[virtualRow.index];
            const isSelected = selectedPathSet.has(found.path);
            const isSuggested = selectedPaths.length === 0 && virtualRow.index === 0;
            return (
              <div
                key={found.path}
                role="option"
                aria-selected={isSelected}
                className={`${styles.row} ${isSelected ? styles.selected : ""} ${isSuggested ? styles.suggested : ""} ${
                  isMatchDimmed?.(found) ? styles.dimmed : ""
                }`}
                data-drop-path={found.kind === "directory" ? found.path : undefined}
                style={{ height: ROW_HEIGHT, transform: `translateY(${virtualRow.start}px)` }}
                onPointerDown={(event) => handleRowPointerDown(event, found)}
                onMouseDown={handleRowMouseDown}
                onClick={(event) => handleRowClick(event, found)}
                onContextMenu={(event) => handleRowContextMenu(event, found)}
                onDoubleClick={() => onOpenMatch(found)}
              >
                <span className={styles.name}>
                  <Icon name={found.kind === "directory" ? "folder" : "file"} className={found.kind === "directory" ? styles.folderIcon : styles.fileIcon} />
                  {renderNameEditor?.(found) ?? (
                    <span className={styles.nameText}>
                      <HighlightedName name={found.name} query={text} />
                    </span>
                  )}
                </span>
                <span className={styles.secondary} title={found.relativeFolder}>
                  {found.relativeFolder || "—"}
                </span>
                <span className={styles.secondary}>{found.kind === "directory" ? "" : formatFileSize(found.sizeInBytes)}</span>
                <span className={styles.secondary}>{formatModifiedDate(found.modifiedAtMillis)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
