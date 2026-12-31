import type { TabDropTarget } from "./tab-drop-target";

export interface TabBarDragLayout {
  /** Index of the dragged tab in this bar while its slot closes, or null when no tab is leaving the bar. */
  removedIndex: number | null;
  /** Index of the gap in the tabs without the dragged one, or null when no gap is open in this bar. */
  gapIndex: number | null;
}

/**
 * The layout of a bar while a tab is dragged. The dragged tab stays in its slot (invisible), so the tabs
 * after it slide back by one slot when it leaves, and the tabs after the gap slide forward by one slot.
 */
export function tabBarDragLayout(
  target: TabDropTarget | null,
  draggedIndex: number | null,
  paneId: string,
): TabBarDragLayout {
  if (target === null) return { removedIndex: null, gapIndex: null };
  const gapIndex = target.type === "bar" && target.paneId === paneId ? target.index : null;
  return { removedIndex: draggedIndex, gapIndex };
}

/** Horizontal shift in pixels of the tab at `index`, where one slot is the dragged tab width plus the tab spacing. */
export function tabShiftPx(index: number, layout: TabBarDragLayout, slotPx: number): number {
  const { removedIndex, gapIndex } = layout;
  const indexWithoutDragged = removedIndex !== null && index > removedIndex ? index - 1 : index;
  const opensGap = gapIndex !== null && indexWithoutDragged >= gapIndex;
  const closesSlot = removedIndex !== null && index > removedIndex;
  return (opensGap ? slotPx : 0) - (closesSlot ? slotPx : 0);
}
