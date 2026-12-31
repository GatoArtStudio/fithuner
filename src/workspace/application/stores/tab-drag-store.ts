import type { ReactNode } from "react";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { Rect, TabDropTarget } from "../../domain/services/tab-drop/tab-drop-target";

export type TabDragPhase = "dragging" | "returning" | "settling";

export interface TabDrag {
  tabId: string;
  sourcePaneId: string;
  title: ReactNode;
  /** The tab when the drag started: the floating copy starts there and returns there. */
  tabRect: Rect;
  phase: TabDragPhase;
  target: TabDropTarget | null;
  /** The area a side or pane drop highlights, in viewport coordinates. */
  targetRect: Rect | null;
}

export interface TabDragState {
  drag: TabDrag | null;
  begin: (drag: Pick<TabDrag, "tabId" | "sourcePaneId" | "title" | "tabRect">) => void;
  setTarget: (target: TabDropTarget | null, targetRect: Rect | null) => void;
  returnHome: () => void;
  settle: () => void;
  end: () => void;
}

export type TabDragStore = StoreApi<TabDragState>;

export function createTabDragStore(): TabDragStore {
  return createStore<TabDragState>((set, get) => {
    function changePhase(phase: TabDragPhase) {
      const current = get().drag;
      if (current) set({ drag: { ...current, phase, target: null, targetRect: null } });
    }

    return {
      drag: null,
      begin: (drag) => set({ drag: { ...drag, phase: "dragging", target: null, targetRect: null } }),
      setTarget: (target, targetRect) => {
        const current = get().drag;
        if (current) set({ drag: { ...current, target, targetRect } });
      },
      returnHome: () => changePhase("returning"),
      settle: () => changePhase("settling"),
      end: () => set({ drag: null }),
    };
  });
}
