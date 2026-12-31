import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { blockSelection } from "../../../shared/drag-and-drop/block-selection";
import { suppressNextClick } from "../../../shared/drag-and-drop/suppress-next-click";
import {
  isSameTarget,
  resolveTabDropTarget,
  type DropArea,
  type Point,
  type TabDropTarget,
} from "../../domain/services/tab-drop/tab-drop-target";
import { allTabs, findPane, findTab, isSplit } from "../../domain/services/workspace-queries";
import type { Workspace } from "../../domain/entities/workspace";
import { useTabDragStoreApi, useWorkspaceStoreApi } from "../context/WorkspaceContext";
import {
  currentTabBarGeometry,
  measureDropAreas,
  measureTabBars,
  moveCopyBy,
  rectOf,
  type TabBarMeasure,
} from "./tab-drag-dom";

const DRAG_START_DISTANCE_PX = 5;

function isTargetGone(workspace: Workspace, tabId: string, target: TabDropTarget | null): boolean {
  if (!findTab(workspace, tabId)) return true;
  return target !== null && target.type !== "side" && !findPane(workspace, target.paneId);
}

/**
 * Pointer drag of one tab, for the bar of a pane. Nothing in the workspace changes until release:
 * the drag state only tells the tabs and the floating copy where they are going.
 */
export function useTabDrag(paneId: string) {
  const workspaceStore = useWorkspaceStoreApi();
  const dragStore = useTabDragStoreApi();
  const activeGesture = useRef<{ abort: () => void } | null>(null);

  useEffect(() => () => activeGesture.current?.abort(), []);

  return function startTabDrag(event: ReactPointerEvent<HTMLElement>, tabId: string, title: ReactNode) {
    if (event.button !== 0) return;
    activeGesture.current?.abort();

    const tabElement = event.currentTarget;
    const pressPoint: Point = { x: event.clientX, y: event.clientY };
    const releaseSelection = blockSelection();
    const gesture = { abort };
    let isDragging = false;
    let isTornDown = false;
    let bars: TabBarMeasure[] = [];
    let areas: DropArea[] = [];
    let target: TabDropTarget | null = null;
    let unsubscribe: () => void = () => {};

    function teardown() {
      if (isTornDown) return;
      isTornDown = true;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handleCancel);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("blur", handleCancel);
      releaseSelection();
      unsubscribe();
      if (activeGesture.current === gesture) activeGesture.current = null;
    }

    function abort() {
      const wasDragging = isDragging;
      teardown();
      if (wasDragging) dragStore.getState().end();
    }

    function beginDrag(event: PointerEvent) {
      const { workspace } = workspaceStore.getState();
      bars = measureTabBars(tabId);
      areas = measureDropAreas(bars, paneId, isSplit(workspace), allTabs(workspace).length > 1);
      tabElement.setPointerCapture?.(event.pointerId);
      dragStore.getState().begin({ tabId, sourcePaneId: paneId, title, tabRect: rectOf(tabElement) });
      isDragging = true;
      unsubscribe = workspaceStore.subscribe((state) => {
        if (isTargetGone(state.workspace, tabId, target)) abort();
      });
    }

    function updateTarget(point: Point) {
      const next = resolveTabDropTarget(point, bars.map(currentTabBarGeometry), areas);
      if (isSameTarget(next, target)) return;
      target = next;
      const area = next === null || next.type === "bar" ? undefined : areas.find((candidate) => isSameTarget(candidate.target, next));
      dragStore.getState().setTarget(next, area?.rect ?? null);
    }

    function handlePointerMove(event: PointerEvent) {
      const point: Point = { x: event.clientX, y: event.clientY };
      if (!isDragging) {
        if (Math.hypot(point.x - pressPoint.x, point.y - pressPoint.y) < DRAG_START_DISTANCE_PX) return;
        beginDrag(event);
      }
      moveCopyBy(point.x - pressPoint.x, point.y - pressPoint.y);
      updateTarget(point);
    }

    function finish(shouldCommit: boolean) {
      const wasDragging = isDragging;
      const finalTarget = target;
      teardown();
      if (!wasDragging) return;

      suppressNextClick();
      if (shouldCommit && finalTarget !== null) {
        dragStore.getState().settle();
        applyTarget(finalTarget);
      } else {
        dragStore.getState().returnHome();
      }
    }

    function applyTarget(next: TabDropTarget) {
      const actions = workspaceStore.getState();
      if (next.type === "bar") actions.placeTab(tabId, next.paneId, next.index);
      else if (next.type === "side") actions.moveTabToSide(tabId, next.side);
      else actions.moveTabToPane(tabId, next.paneId);
    }

    function handlePointerUp() {
      finish(true);
    }

    function handleCancel() {
      finish(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      // The button is still down: the click comes when it is released, and must not activate the tab.
      if (isDragging) window.addEventListener("pointerup", suppressNextClick, { capture: true, once: true });
      finish(false);
    }

    activeGesture.current = gesture;
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handleCancel);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("blur", handleCancel);
  };
}
