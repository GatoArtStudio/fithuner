export const HOVER_OPEN_DELAY_MS = 600;

/**
 * Runs after the opened tab has been committed. A zero delay is enough: the tab switch is a state
 * update, and React applies it before the next macrotask.
 */
const REEVALUATE_DELAY_MS = 0;

export interface HoverOpenTimerOptions {
  open: (tabId: string) => void;
  /** Evaluates the drop target again, so a drop without moving goes where the highlight says. */
  reevaluate: () => void;
  delayMs?: number;
}

export interface HoverOpenTimer {
  /** The tab under the pointer, or null. The timer restarts only when the tab changes, not while the pointer moves inside it. */
  hover: (tabId: string | null) => void;
  /** Ends the hover: the drag dropped, was cancelled, left the window, or the pointer left the tab. */
  cancel: () => void;
}

export function createHoverOpenTimer({
  open,
  reevaluate,
  delayMs = HOVER_OPEN_DELAY_MS,
}: HoverOpenTimerOptions): HoverOpenTimer {
  let hoveredTabId: string | null = null;
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let reevaluateTimer: ReturnType<typeof setTimeout> | null = null;

  function stopOpenTimer() {
    if (openTimer !== null) clearTimeout(openTimer);
    openTimer = null;
  }

  return {
    hover(tabId) {
      if (tabId === hoveredTabId) return;
      stopOpenTimer();
      hoveredTabId = tabId;
      if (tabId === null) return;
      openTimer = setTimeout(() => {
        openTimer = null;
        open(tabId);
        reevaluateTimer = setTimeout(() => {
          reevaluateTimer = null;
          reevaluate();
        }, REEVALUATE_DELAY_MS);
      }, delayMs);
    },
    cancel() {
      stopOpenTimer();
      if (reevaluateTimer !== null) clearTimeout(reevaluateTimer);
      reevaluateTimer = null;
      hoveredTabId = null;
    },
  };
}
