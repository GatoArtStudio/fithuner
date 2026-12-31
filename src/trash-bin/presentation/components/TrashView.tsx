import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { formatFileSize, formatModifiedDate } from "../../../directory-browsing";
import { ContextMenu, type ContextMenuItem } from "../../../shared/components/ContextMenu";
import { Icon } from "../../../shared/icons/Icon";
import { pageStep, shouldFollowCursor, targetIndexForKey } from "../../../shared/selection";
import { countLabel } from "../../domain/services/trash-messages";
import { selectListedIds } from "../../domain/services/listed-selection";
import { useTrash } from "../context/TrashContext";
import { useTrashView } from "../context/TrashViewContext";
import { TrashToolbar } from "./TrashToolbar";
import styles from "./TrashView.module.css";

const ROW_HEIGHT = 34;
const KEYBOARD_MENU_OFFSET = 48;

interface MenuState {
  x: number;
  y: number;
  trigger: HTMLElement | null;
}

export function TrashView() {
  const entries = useTrash((state) => state.entries);
  const status = useTrash((state) => state.status);
  const errorMessage = useTrash((state) => state.errorMessage);
  const isBusy = useTrash((state) => state.isBusy);
  const load = useTrash((state) => state.load);
  const restore = useTrash((state) => state.restore);
  const requestPurge = useTrash((state) => state.requestPurge);
  const requestEmpty = useTrash((state) => state.requestEmpty);
  const storedSelectedIds = useTrashView((state) => state.selectedIds);
  const isCursorFollowed = useTrashView((state) =>
    shouldFollowCursor({ selected: state.selectedIds, anchor: state.selectionAnchor }),
  );
  const selectOnly = useTrashView((state) => state.selectOnly);
  const toggleSelection = useTrashView((state) => state.toggleSelection);
  const extendSelectionTo = useTrashView((state) => state.extendSelectionTo);
  const selectAll = useTrashView((state) => state.selectAll);
  const invertSelection = useTrashView((state) => state.invertSelection);
  const clearSelection = useTrashView((state) => state.clearSelection);
  const closeTrash = useTrashView((state) => state.close);

  const isListUnavailable = status === "error";
  const selectedIds = useMemo(
    () => (isListUnavailable ? [] : selectListedIds(storedSelectedIds, entries)),
    [isListUnavailable, storedSelectedIds, entries],
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const lastSelectedId = selectedIds[selectedIds.length - 1];
  const entryIds = useMemo(() => entries.map((entry) => entry.id), [entries]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // TanStack Virtual returns unmemoizable functions; the compiler skipping this component is expected
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  useEffect(() => {
    listRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!lastSelectedId || !isCursorFollowed) return;
    const index = entries.findIndex((entry) => entry.id === lastSelectedId);
    if (index !== -1) virtualizer.scrollToIndex(index);
  }, [lastSelectedId, isCursorFollowed, entries, virtualizer]);

  function openMenuAt(x: number, y: number) {
    setMenu({ x, y, trigger: listRef.current });
  }

  function openMenuFromKeyboard() {
    const bounds = listRef.current?.getBoundingClientRect();
    if (bounds && selectedIds.length > 0) openMenuAt(bounds.left + KEYBOARD_MENU_OFFSET, bounds.top + KEYBOARD_MENU_OFFSET);
  }

  function closeMenu() {
    menu?.trigger?.focus();
    setMenu(null);
  }

  function handleRowMouseDown(event: MouseEvent) {
    if (!event.shiftKey) return;
    // Stops the browser from selecting the text between the anchor and the clicked row.
    event.preventDefault();
    listRef.current?.focus({ preventScroll: true });
  }

  function handleRowClick(event: MouseEvent, id: string) {
    if (event.shiftKey) extendSelectionTo(id, entryIds, event.ctrlKey || event.metaKey);
    else if (event.ctrlKey || event.metaKey) toggleSelection(id);
    else selectOnly(id);
  }

  function moveCursorTo(id: string, event: KeyboardEvent) {
    if (event.shiftKey) extendSelectionTo(id, entryIds, event.ctrlKey || event.metaKey);
    else selectOnly(id);
  }

  function handleRowContextMenu(event: MouseEvent, id: string) {
    event.preventDefault();
    event.stopPropagation();
    if (!selectedIdSet.has(id)) selectOnly(id);
    openMenuAt(event.clientX, event.clientY);
  }

  function handleKeyDown(event: KeyboardEvent) {
    const currentIndex = entries.findIndex((entry) => entry.id === lastSelectedId);
    const targetIndex = targetIndexForKey(
      event.key,
      currentIndex,
      entries.length,
      pageStep(scrollContainerRef.current?.clientHeight ?? 0, ROW_HEIGHT),
    );
    if (targetIndex !== null) {
      moveCursorTo(entries[targetIndex].id, event);
      event.preventDefault();
      return;
    }

    switch (event.key) {
      case "Delete":
        requestPurge(selectedIds);
        break;
      case "Escape":
        clearSelection();
        break;
      case "ContextMenu":
        openMenuFromKeyboard();
        break;
      case "F10":
        if (!event.shiftKey) return;
        openMenuFromKeyboard();
        break;
      case "a":
      case "A":
        if (!(event.ctrlKey || event.metaKey)) return;
        if (event.shiftKey) invertSelection(entryIds);
        else selectAll(entryIds);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  const menuItems: ContextMenuItem[] = [
    { label: "Restore", onSelect: () => void restore(selectedIds) },
    { label: "Delete permanently", isDanger: true, onSelect: () => requestPurge(selectedIds) },
  ];

  const isLoadingFirstTime = entries.length === 0 && status !== "ready" && status !== "error";
  const isEmpty = status === "ready" && entries.length === 0;

  return (
    <div className={styles.container}>
      <TrashToolbar
        hasSelection={selectedIds.length > 0}
        isEmpty={entries.length === 0 || isListUnavailable}
        isBusy={isBusy}
        onRestore={() => void restore(selectedIds)}
        onDeletePermanently={() => requestPurge(selectedIds)}
        onEmpty={requestEmpty}
        onClose={closeTrash}
      />

      {status === "error" ? (
        <div className={styles.errorState} role="alert">
          <p>{errorMessage}</p>
          <button type="button" className={styles.button} onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className={styles.header} role="row">
            <span>Name</span>
            <span>Original location</span>
            <span>Deleted</span>
            <span>Size</span>
          </div>

          <div
            ref={listRef}
            className={styles.listArea}
            role="listbox"
            aria-multiselectable="true"
            aria-label="Trash contents"
            aria-busy={isLoadingFirstTime}
            tabIndex={0}
            onKeyDown={handleKeyDown}
          >
            {isLoadingFirstTime && <p className={styles.message}>Loading the trash…</p>}
            {isEmpty && <p className={styles.message}>The trash is empty</p>}

            <div ref={scrollContainerRef} className={styles.scrollArea}>
              <div className={styles.rows} style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const entry = entries[virtualRow.index];
                  const isSelected = selectedIdSet.has(entry.id);
                  return (
                    <div
                      key={entry.id}
                      role="option"
                      aria-selected={isSelected}
                      className={`${styles.row} ${isSelected ? styles.selected : ""}`}
                      style={{ height: ROW_HEIGHT, transform: `translateY(${virtualRow.start}px)` }}
                      onMouseDown={handleRowMouseDown}
                      onClick={(event) => handleRowClick(event, entry.id)}
                      onContextMenu={(event) => handleRowContextMenu(event, entry.id)}
                    >
                      <span className={styles.nameCell}>
                        <Icon
                          name={entry.kind === "directory" ? "folder" : "file"}
                          className={entry.kind === "directory" ? styles.folderIcon : styles.fileIcon}
                        />
                        <span className={styles.name}>{entry.name}</span>
                      </span>
                      <span className={styles.secondaryCell}>{entry.originalParentPath}</span>
                      <span className={styles.secondaryCell}>{formatModifiedDate(entry.deletedAtMillis)}</span>
                      <span className={styles.secondaryCell}>
                        {entry.kind === "file" && entry.sizeInBytes !== null ? formatFileSize(entry.sizeInBytes) : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {!isListUnavailable && (
        <footer className={styles.status} role="status">
          {countLabel(entries.length)}
        </footer>
      )}

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={closeMenu} />}
    </div>
  );
}
