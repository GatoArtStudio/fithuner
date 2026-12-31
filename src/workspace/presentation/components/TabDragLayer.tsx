import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import type { Rect } from "../../domain/services/tab-drop/tab-drop-target";
import { useTabDragState, useWorkspace } from "../context/WorkspaceContext";
import { moveCopyBy, tabRectOf } from "../hooks/tab-drag-dom";
import styles from "./TabDragLayer.module.css";

/** Longer than the motion token: it only runs when no transitionend comes, such as with reduced motion. */
const SETTLE_FALLBACK_MS = 300;

function sizeOf(rect: Rect) {
  return { width: rect.right - rect.left, height: rect.bottom - rect.top };
}

/** The floating copy of the dragged tab and the area a side or pane drop highlights. Both sit above everything. */
export function TabDragLayer() {
  const drag = useTabDragState((state) => state.drag);
  const end = useTabDragState((state) => state.end);
  const workspace = useWorkspace((state) => state.workspace);

  useLayoutEffect(() => {
    if (!drag || drag.phase === "dragging") return;
    if (drag.phase === "returning") {
      moveCopyBy(0, 0);
    } else {
      const realTab = tabRectOf(drag.tabId);
      if (!realTab) {
        end();
        return;
      }
      moveCopyBy(realTab.left - drag.tabRect.left, realTab.top - drag.tabRect.top);
    }
    const timer = window.setTimeout(end, SETTLE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [drag, workspace, end]);

  if (!drag) return null;

  const highlight = drag.phase === "dragging" && drag.target?.type !== "bar" ? drag.targetRect : null;

  return createPortal(
    <>
      {highlight && (
        <div
          className={styles.highlight}
          aria-hidden="true"
          style={{ left: highlight.left, top: highlight.top, ...sizeOf(highlight) }}
        />
      )}
      <div
        className={styles.copy}
        aria-hidden="true"
        data-phase={drag.phase}
        data-tab-drag-copy
        style={{ left: drag.tabRect.left, top: drag.tabRect.top, ...sizeOf(drag.tabRect) }}
        onTransitionEnd={() => {
          if (drag.phase !== "dragging") end();
        }}
      >
        <span className={styles.title}>{drag.title}</span>
      </div>
    </>,
    document.body,
  );
}
