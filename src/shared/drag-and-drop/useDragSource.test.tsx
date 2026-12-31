import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DragAndDropProvider, type DragModifiers } from "./DragAndDropContext";
import { createDragSessionStore } from "./drag-session-store";
import { useDragSource } from "./useDragSource";

function pointer(type: string, clientX: number, clientY: number, init: MouseEventInit = {}) {
  window.dispatchEvent(new MouseEvent(type, { clientX, clientY, ...init }));
}

const copyWhenCtrl = (_paths: string[], _target: string, modifiers: DragModifiers) =>
  modifiers.copyKey ? ("copy" as const) : ("move" as const);

function setup(canDrop = () => true, withLeaveHandler = false, canLeaveWindow = () => true, modeFor = copyWhenCtrl) {
  const store = createDragSessionStore();
  const onDrop = vi.fn();
  const onLeaveWindow = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DragAndDropProvider
      store={store}
      canDrop={canDrop}
      modeFor={modeFor}
      describeLocation={(location) => location}
      canLeaveWindow={canLeaveWindow}
      onDrop={onDrop}
      onLeaveWindow={withLeaveHandler ? onLeaveWindow : undefined}
    >
      {children}
    </DragAndDropProvider>
  );
  const { result } = renderHook(() => useDragSource(), { wrapper });
  document.body.innerHTML = '<div id="folder" data-drop-path="/docs"></div>';
  document.elementFromPoint = vi.fn(() => document.getElementById("folder"));
  return { store, onDrop, onLeaveWindow, beginDrag: result.current };
}

const payload = { paths: ["/a.txt"], label: "a.txt" };
const start = { button: 0, clientX: 0, clientY: 0 };

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useDragSource", () => {
  it("does not start a drag before the pointer moves past the threshold", () => {
    const { store, onDrop, beginDrag } = setup();

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 2, 1);
      pointer("pointerup", 2, 1);
    });

    expect(store.getState().session).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("drops onto the hovered target as a move", () => {
    const { store, onDrop, beginDrag } = setup();

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    expect(store.getState().session?.hoverPath).toBe("/docs");

    act(() => pointer("pointerup", 40, 40));

    expect(onDrop).toHaveBeenCalledWith({ paths: ["/a.txt"], targetPath: "/docs", mode: "move" });
    expect(store.getState().session).toBeNull();
  });

  it("copies when Ctrl is held", () => {
    const { onDrop, beginDrag } = setup();

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40, { ctrlKey: true });
      pointer("pointerup", 40, 40, { ctrlKey: true });
    });

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ mode: "copy" }));
  });

  it("shows the action of the hovered folder in the session, and drops with the keys of the release", () => {
    const modeFor = vi.fn(copyWhenCtrl);
    const { store, onDrop, beginDrag } = setup(() => true, false, () => true, modeFor);

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40, { ctrlKey: true });
    });
    expect(store.getState().session?.mode).toBe("copy");

    act(() => pointer("pointerup", 40, 40));

    expect(modeFor).toHaveBeenLastCalledWith(["/a.txt"], "/docs", { copyKey: false, moveKey: false });
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ mode: "move" }));
  });

  it("ignores targets that cannot accept the dragged items", () => {
    const { store, onDrop, beginDrag } = setup(() => false);

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    expect(store.getState().session?.hoverPath).toBeNull();

    act(() => pointer("pointerup", 40, 40));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("cancels with Escape", () => {
    const { store, onDrop, beginDrag } = setup();

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      pointer("pointerup", 40, 40);
    });

    expect(store.getState().session).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("only starts with the primary button", () => {
    const { store, beginDrag } = setup();

    act(() => {
      beginDrag({ ...start, button: 2 }, payload);
      pointer("pointermove", 40, 40);
    });

    expect(store.getState().session).toBeNull();
  });

  describe("leaving the window", () => {
    const outside = () => window.innerWidth + 50;

    it("hands the drag over to the system once, as a copy, and ends the in-app drag without dropping", () => {
      const { store, onDrop, onLeaveWindow, beginDrag } = setup(() => true, true);

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        pointer("pointermove", outside(), 40);
        pointer("pointermove", outside() + 10, 40);
        pointer("pointerup", outside(), 40);
      });

      expect(onLeaveWindow).toHaveBeenCalledTimes(1);
      expect(onLeaveWindow).toHaveBeenCalledWith({ paths: ["/a.txt"], mode: "copy" });
      expect(store.getState().session).toBeNull();
      expect(onDrop).not.toHaveBeenCalled();
    });

    it("starts no system drag for paths that must stay in Fithuner, and cancels nothing", () => {
      const { store, onDrop, onLeaveWindow, beginDrag } = setup(() => true, true, () => false);

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        pointer("pointermove", outside(), 40);
        document.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
      });

      expect(onLeaveWindow).not.toHaveBeenCalled();
      expect(store.getState().session).not.toBeNull();

      act(() => {
        pointer("pointermove", 40, 40);
        pointer("pointerup", 40, 40);
      });

      expect(onDrop).toHaveBeenCalledWith({ paths: ["/a.txt"], targetPath: "/docs", mode: "move" });
    });

    it("drops nothing when the pointer is released outside the window", () => {
      const { store, onDrop, onLeaveWindow, beginDrag } = setup(() => true, true, () => false);
      const folder = document.getElementById("folder");
      document.elementFromPoint = vi.fn((x: number) => (x > window.innerWidth ? null : folder));

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        pointer("pointermove", outside(), 40);
        pointer("pointerup", outside(), 40);
      });

      expect(onLeaveWindow).not.toHaveBeenCalled();
      expect(onDrop).not.toHaveBeenCalled();
      expect(store.getState().session).toBeNull();
    });

    it("offers a move while Shift is held", () => {
      const { onLeaveWindow, beginDrag } = setup(() => true, true);

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        pointer("pointermove", -5, 40, { shiftKey: true });
      });

      expect(onLeaveWindow).toHaveBeenCalledWith({ paths: ["/a.txt"], mode: "move" });
    });

    it("also hands over when the document reports that the pointer left", () => {
      const { onLeaveWindow, beginDrag } = setup(() => true, true);

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        document.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
        document.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
      });

      expect(onLeaveWindow).toHaveBeenCalledTimes(1);
    });

    it("does nothing before the drag has started or after it was cancelled", () => {
      const { onLeaveWindow, beginDrag } = setup(() => true, true);

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 2, 1);
        document.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
      });
      expect(onLeaveWindow).not.toHaveBeenCalled();

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        pointer("pointermove", outside(), 40);
        document.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
      });
      expect(onLeaveWindow).not.toHaveBeenCalled();
    });

    it("keeps working as before when no handler is configured", () => {
      const { store, beginDrag } = setup();

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", outside(), 40);
      });

      expect(store.getState().session).not.toBeNull();
      act(() => pointer("pointerup", outside(), 40));
      expect(store.getState().session).toBeNull();
    });
  });
});
