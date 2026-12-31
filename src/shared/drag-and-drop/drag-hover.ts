import type { DragAndDropConfig, DragMode, DragModifiers } from "./DragAndDropContext";
import { findDropTargetAt, findTabIdAt, highlightDropTarget } from "./drop-targets";
import { createHoverOpenTimer } from "./hover-open-timer";

export interface Position {
  x: number;
  y: number;
}

export interface DragHoverState {
  /** The folder a drop goes to, or null when nothing here accepts the files. */
  hoverPath: string | null;
  mode: DragMode;
}

export interface DragHover {
  evaluate: (position: Position, modifiers: DragModifiers) => DragHoverState;
  /** Evaluates again without a pointer move: a modifier key changed. */
  showWith: (modifiers: DragModifiers) => void;
  /** Ends the highlight and the wait to open a tab. */
  clear: () => void;
}

type DragHoverConfig = Pick<DragAndDropConfig, "store" | "canDrop" | "modeFor" | "onOpenTab">;

/** What dragged files would do at a point: target, copy or move, highlight, and opening the tab under them. */
export function createDragHover(
  paths: string[],
  start: Position,
  { store, canDrop, modeFor, onOpenTab }: DragHoverConfig,
): DragHover {
  let state: DragHoverState = { hoverPath: null, mode: "move" };
  let lastPosition = start;
  let lastModifiers: DragModifiers = { copyKey: false, moveKey: false };
  const tabOpening = createHoverOpenTimer({
    open: (tabId) => onOpenTab?.(tabId),
    reevaluate: () => showWith(lastModifiers),
  });

  function evaluate(position: Position, modifiers: DragModifiers): DragHoverState {
    lastPosition = position;
    lastModifiers = modifiers;
    const candidate = findDropTargetAt(position.x, position.y);
    const hoverPath = candidate !== null && canDrop(paths, candidate) ? candidate : null;
    state = { hoverPath, mode: hoverPath === null ? state.mode : modeFor(paths, hoverPath, modifiers) };
    highlightDropTarget(hoverPath);
    tabOpening.hover(hoverPath === null ? null : findTabIdAt(position.x, position.y));
    return state;
  }

  function showWith(modifiers: DragModifiers) {
    store.getState().update(evaluate(lastPosition, modifiers));
  }

  return {
    evaluate,
    showWith,
    clear: () => {
      tabOpening.cancel();
      highlightDropTarget(null);
    },
  };
}
