import { useCallback } from "react";
import { useDragAndDropConfig, type DragModifiers } from "./DragAndDropContext";
import { blockSelection } from "./block-selection";
import { modifiersAfterKey, modifiersOf } from "./drag-modifiers";
import { createDragHover, type Position } from "./drag-hover";
import { suppressNextClick } from "./suppress-next-click";
import { isAtWindowEdge, isOutsideWindow } from "./window-bounds";

const DRAG_START_DISTANCE_PX = 5;

export interface DragPayload {
  paths: string[];
  label: string;
}

export interface DragStartEvent {
  button: number;
  clientX: number;
  clientY: number;
}

export function useDragSource() {
  const { store, canDrop, modeFor, onDrop, onLeaveWindow, canLeaveWindow, leavesAtWindowEdge, onOpenTab } =
    useDragAndDropConfig();

  return useCallback(
    (startEvent: DragStartEvent, payload: DragPayload) => {
      if (startEvent.button !== 0) return;

      let isDragging = false;
      const releaseSelection = blockSelection();
      const canStartSystemDrag = onLeaveWindow !== undefined && (canLeaveWindow?.(payload.paths) ?? true);
      const hover = createDragHover(
        payload.paths,
        { x: startEvent.clientX, y: startEvent.clientY },
        { store, canDrop, modeFor, onOpenTab },
      );
      /** A drag that starts next to the edge stays inside until it has moved away from it once. */
      let hasLeftEdge = false;

      function mustLeaveWindow(position: Position): boolean {
        if (!canStartSystemDrag) return false;
        const windowSize = { width: window.innerWidth, height: window.innerHeight };
        if (isOutsideWindow(position, windowSize)) return true;
        const isAtEdge = isAtWindowEdge(position, windowSize);
        hasLeftEdge ||= !isAtEdge;
        return leavesAtWindowEdge === true && isAtEdge && hasLeftEdge;
      }

      function leaveWindow(modifiers: DragModifiers) {
        finish();
        onLeaveWindow?.({ ...payload, mode: modifiers.moveKey ? "move" : "copy" });
      }

      function handleDocumentLeave(event: MouseEvent) {
        if (isDragging && canStartSystemDrag) leaveWindow(modifiersOf(event));
      }

      function handlePointerMove(event: PointerEvent) {
        if (!isDragging) {
          const distance = Math.hypot(event.clientX - startEvent.clientX, event.clientY - startEvent.clientY);
          if (distance < DRAG_START_DISTANCE_PX) return;
          isDragging = true;
          store.getState().begin({
            label: payload.label,
            itemCount: payload.paths.length,
            x: event.clientX,
            y: event.clientY,
            hoverPath: null,
            mode: "move",
          });
        }
        const position = { x: event.clientX, y: event.clientY };
        if (mustLeaveWindow(position)) {
          leaveWindow(modifiersOf(event));
          return;
        }
        store.getState().update({ ...position, ...hover.evaluate(position, modifiersOf(event)) });
      }

      /** Drops on the hovered folder when it gets the keys of the release, and only cancels without them. */
      function finish(modifiers?: DragModifiers) {
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handleCancel);
        window.removeEventListener("keydown", handleKeyDown, true);
        window.removeEventListener("keyup", handleModifierKey, true);
        window.removeEventListener("blur", handleCancel);
        document.documentElement.removeEventListener("mouseleave", handleDocumentLeave);
        releaseSelection();
        const dropTarget = store.getState().session?.hoverPath ?? null;
        hover.clear();
        if (!isDragging) return;

        store.getState().end();
        suppressNextClick();
        if (modifiers !== undefined && dropTarget !== null) {
          onDrop({
            paths: payload.paths,
            targetPath: dropTarget,
            mode: modeFor(payload.paths, dropTarget, modifiers),
          });
        }
      }

      function handlePointerUp(event: PointerEvent) {
        finish(modifiersOf(event));
      }

      function handleCancel() {
        finish();
      }

      function handleModifierKey(event: KeyboardEvent) {
        const modifiers = modifiersAfterKey(event);
        if (isDragging && modifiers !== null && !event.repeat) hover.showWith(modifiers);
      }

      function handleKeyDown(event: KeyboardEvent) {
        handleModifierKey(event);
        if (event.key !== "Escape") return;
        event.stopPropagation();
        finish();
      }

      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handleCancel);
      window.addEventListener("keydown", handleKeyDown, true);
      window.addEventListener("keyup", handleModifierKey, true);
      window.addEventListener("blur", handleCancel);
      document.documentElement.addEventListener("mouseleave", handleDocumentLeave);
    },
    [store, canDrop, modeFor, onDrop, onLeaveWindow, canLeaveWindow, leavesAtWindowEdge, onOpenTab],
  );
}
