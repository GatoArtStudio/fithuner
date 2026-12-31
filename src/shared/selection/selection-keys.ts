export const MINIMUM_PAGE_STEP = 1;
const ROWS_LOST_PER_PAGE = 1;

/** How many rows one PageUp or PageDown moves: a visible page minus one row, so the last row stays in view. */
export function pageStep(visibleHeight: number, rowHeight: number): number {
  const rowsInView = Math.floor(visibleHeight / rowHeight) - ROWS_LOST_PER_PAGE;
  return Math.max(MINIMUM_PAGE_STEP, rowsInView);
}

const NO_CURSOR = -1;

function clampIndex(index: number, count: number): number {
  return Math.max(0, Math.min(index, count - 1));
}

/**
 * The index a navigation key moves the cursor to, or null when the key is not a navigation key.
 * With no cursor (index -1), the arrows and the page keys start from the first item.
 */
export function targetIndexForKey(key: string, cursorIndex: number, count: number, step: number): number | null {
  if (count === 0) return null;
  const origin = cursorIndex === NO_CURSOR ? 0 : cursorIndex;
  switch (key) {
    case "ArrowDown":
      return cursorIndex === NO_CURSOR ? 0 : clampIndex(cursorIndex + 1, count);
    case "ArrowUp":
      return cursorIndex === NO_CURSOR ? 0 : clampIndex(cursorIndex - 1, count);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "PageDown":
      return clampIndex(origin + step, count);
    case "PageUp":
      return clampIndex(origin - step, count);
    default:
      return null;
  }
}
