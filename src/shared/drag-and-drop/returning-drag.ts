import type { DragAndDropConfig, DragModifiers } from "./DragAndDropContext";
import { createDragHover, type DragHover, type Position } from "./drag-hover";

type SystemDragEvent = { type: "enter" | "over" | "drop"; position: Position } | { type: "leave" };

type ReturningDragConfig = Pick<DragAndDropConfig, "store" | "canDrop" | "modeFor" | "onDrop" | "onOpenTab">;

interface DraggedFiles {
  paths: string[];
  label: string;
}

/**
 * Files of Fithuner that the system carries and that come back over the window. They behave as in a drag that never
 * left: same targets, label and copy or move, instead of being copied as files of another application.
 */
export function createReturningDrag(config: ReturningDragConfig) {
  const { store, onDrop } = config;
  let files: DraggedFiles | null = null;
  let modifiers: DragModifiers = { copyKey: false, moveKey: false };
  let hover: DragHover | null = null;

  function leave() {
    if (hover === null) return;
    hover.clear();
    hover = null;
    store.getState().end();
  }

  function end() {
    leave();
    files = null;
  }

  return {
    begin(dragged: DraggedFiles) {
      end();
      files = dragged;
      modifiers = { copyKey: false, moveKey: false };
    },

    end,

    setModifiers(next: DragModifiers) {
      modifiers = next;
      hover?.showWith(next);
    },

    /** True when the event belongs to files of Fithuner, so nobody else must handle it. */
    handle(event: SystemDragEvent): boolean {
      if (files === null) return false;
      if (event.type === "leave") {
        leave();
        return true;
      }

      const { paths, label } = files;
      const { position } = event;
      if (hover === null) {
        hover = createDragHover(paths, position, config);
        store.getState().begin({ label, itemCount: paths.length, ...position, hoverPath: null, mode: "move" });
      }
      const target = hover.evaluate(position, modifiers);
      if (event.type !== "drop") {
        store.getState().update({ ...position, ...target });
        return true;
      }
      end();
      if (target.hoverPath !== null) onDrop({ paths, targetPath: target.hoverPath, mode: target.mode });
      return true;
    },
  };
}
