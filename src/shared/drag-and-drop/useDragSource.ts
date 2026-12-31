import { useCallback } from "react";
import { useDragAndDropConfig, type DragMode, type DragModifiers } from "./DragAndDropContext";
import { blockSelection } from "./block-selection";
import { modifiersAfterKey, modifiersOf } from "./drag-modifiers";
import { findDropTargetAt, findTabIdAt, highlightDropTarget } from "./drop-targets";
import { createHoverOpenTimer } from "./hover-open-timer";
import { suppressNextClick } from "./suppress-next-click";
import { isOutsideWindow } from "./window-bounds";

const DRAG_START_DISTANCE_PX = 5;

export interface DragPayload {
  paths: string[];
  label: string;
}

interface Position {
  x: number;
  y: number;
}

export interface DragStartEvent {
  button: number;
  clientX: number;
  clientY: number;
}

export function useDragSource() {
  const { store, canDrop, modeFor, onDrop, onLeaveWindow, canLeaveWindow, onOpenTab } = useDragAndDropConfig();

  return useCallback(
    (startEvent: DragStartEvent, payload: DragPayload) => {
      if (startEvent.button !== 0) return;

      let isDragging = false;
      let hoverPath: string | null = null;
      let mode: DragMode = "move";
      let lastModifiers: DragModifiers = { copyKey: false, moveKey: false };
      let lastPosition: Position = { x: startEvent.clientX, y: startEvent.clientY };
      const releaseSelection = blockSelection();
      const canStartSystemDrag = onLeaveWindow !== undefined && (canLeaveWindow?.(payload.paths) ?? true);
      const tabOpening = createHoverOpenTimer({
        open: (tabId) => onOpenTab?.(tabId),
        reevaluate: () => showHoverWith(lastModifiers),
      });

      function evaluateHover(position: Position, modifiers: DragModifiers) {
        lastPosition = position;
        lastModifiers = modifiers;
        const candidate = findDropTargetAt(position.x, position.y);
        hoverPath = candidate !== null && canDrop(payload.paths, candidate) ? candidate : null;
        if (hoverPath !== null) mode = modeFor(payload.paths, hoverPath, modifiers);
        highlightDropTarget(hoverPath);
        tabOpening.hover(hoverPath === null ? null : findTabIdAt(position.x, position.y));
      }

      /** Shows the action again without a pointer move: the tab under it opened, or a modifier key changed. */
      function showHoverWith(modifiers: DragModifiers) {
        evaluateHover(lastPosition, modifiers);
        store.getState().update({ hoverPath, mode });
      }

      function leaveWindow(modifiers: DragModifiers) {
        finish(false);
        onLeaveWindow?.({ paths: payload.paths, mode: modifiers.moveKey ? "move" : "copy" });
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
        const windowSize = { width: window.innerWidth, height: window.innerHeight };
        if (canStartSystemDrag && isOutsideWindow({ x: event.clientX, y: event.clientY }, windowSize)) {
          leaveWindow(modifiersOf(event));
          return;
        }
        evaluateHover({ x: event.clientX, y: event.clientY }, modifiersOf(event));
        store.getState().update({ x: event.clientX, y: event.clientY, hoverPath, mode });
      }

      function finish(shouldDrop: boolean, modifiers: DragModifiers = lastModifiers) {
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handleCancel);
        window.removeEventListener("keydown", handleKeyDown, true);
        window.removeEventListener("keyup", handleModifierKey, true);
        window.removeEventListener("blur", handleCancel);
        document.documentElement.removeEventListener("mouseleave", handleDocumentLeave);
        releaseSelection();
        tabOpening.cancel();
        if (!isDragging) return;

        const dropTarget = hoverPath;
        highlightDropTarget(null);
        store.getState().end();
        suppressNextClick();
        if (shouldDrop && dropTarget !== null) {
          onDrop({
            paths: payload.paths,
            targetPath: dropTarget,
            mode: modeFor(payload.paths, dropTarget, modifiers),
          });
        }
      }

      function handlePointerUp(event: PointerEvent) {
        finish(true, modifiersOf(event));
      }

      function handleCancel() {
        finish(false);
      }

      function handleModifierKey(event: KeyboardEvent) {
        const modifiers = modifiersAfterKey(event);
        if (isDragging && modifiers !== null && !event.repeat) showHoverWith(modifiers);
      }

      function handleKeyDown(event: KeyboardEvent) {
        handleModifierKey(event);
        if (event.key !== "Escape") return;
        event.stopPropagation();
        finish(false);
      }

      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handleCancel);
      window.addEventListener("keydown", handleKeyDown, true);
      window.addEventListener("keyup", handleModifierKey, true);
      window.addEventListener("blur", handleCancel);
      document.documentElement.addEventListener("mouseleave", handleDocumentLeave);
    },
    [store, canDrop, modeFor, onDrop, onLeaveWindow, canLeaveWindow, onOpenTab],
  );
}
