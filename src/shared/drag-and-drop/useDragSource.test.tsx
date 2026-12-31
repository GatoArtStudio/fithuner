import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DragAndDropProvider, type DragModifiers } from "./DragAndDropContext";
import { createDragSessionStore } from "./drag-session-store";
import { HOVER_OPEN_DELAY_MS } from "./hover-open-timer";
import { useDragSource } from "./useDragSource";

function pointer(type: string, clientX: number, clientY: number, init: MouseEventInit = {}) {
  window.dispatchEvent(new MouseEvent(type, { clientX, clientY, ...init }));
}

const copyWhenCtrl = (_paths: string[], _target: string, modifiers: DragModifiers) =>
  modifiers.copyKey ? ("copy" as const) : ("move" as const);

function setup(canDrop = () => true, withLeaveHandler = false, canLeaveWindow = () => true, modeFor = copyWhenCtrl, leavesAtWindowEdge = false) {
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
      leavesAtWindowEdge={leavesAtWindowEdge}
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

  it.each(["Control", "Meta"])("shows copy as soon as %s goes down and move when it goes up, with the pointer still", (key) => {
    const { store, beginDrag } = setup();
    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    expect(store.getState().session?.mode).toBe("move");

    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key })));
    expect(store.getState().session?.mode).toBe("copy");

    // The flag of the released key can still be set in its own event.
    act(() => void window.dispatchEvent(new KeyboardEvent("keyup", { key, ctrlKey: key === "Control", metaKey: key === "Meta" })));
    expect(store.getState().session).toMatchObject({ mode: "move", hoverPath: "/docs", x: 40, y: 40 });
  });

  it("shows nothing for a modifier key before the drag starts or after it ends", () => {
    const { store, beginDrag } = setup();
    const pressCtrl = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control" }));

    act(() => {
      beginDrag(start, payload);
      pressCtrl();
    });
    expect(store.getState().session).toBeNull();

    act(() => {
      pointer("pointermove", 40, 40);
      pointer("pointerup", 40, 40);
      pressCtrl();
    });
    expect(store.getState().session).toBeNull();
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
      expect(onLeaveWindow).toHaveBeenCalledWith({ ...payload, mode: "copy" });
      expect(store.getState().session).toBeNull();
      expect(onDrop).not.toHaveBeenCalled();
    });

    it("hands over at the edge of the window, where a dock can be drawn over it", () => {
      const { onLeaveWindow, beginDrag } = setup(() => true, true, () => true, copyWhenCtrl, true);

      act(() => {
        beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        pointer("pointermove", 40, window.innerHeight - 1);
      });

      expect(onLeaveWindow).toHaveBeenCalledWith({ ...payload, mode: "copy" });
    });

    it("stays inside at the edge when that is off, or while the drag has not moved away from the edge it started at", () => {
      const off = setup(() => true, true);
      act(() => {
        off.beginDrag(start, payload);
        pointer("pointermove", 40, 40);
        pointer("pointermove", 40, window.innerHeight - 1);
        pointer("pointerup", 40, window.innerHeight - 1);
      });
      expect(off.onLeaveWindow).not.toHaveBeenCalled();

      const started = setup(() => true, true, () => true, copyWhenCtrl, true);
      act(() => {
        started.beginDrag(start, payload);
        pointer("pointermove", 0, 40);
      });
      expect(started.onLeaveWindow).not.toHaveBeenCalled();
      act(() => {
        pointer("pointermove", 40, 40);
        pointer("pointermove", 0, 40);
      });
      expect(started.onLeaveWindow).toHaveBeenCalledTimes(1);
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

      expect(onLeaveWindow).toHaveBeenCalledWith({ ...payload, mode: "move" });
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

describe("useDragSource over tabs", () => {
  let pointedElement: Element | null = null;

  function setupTabs(canDrop = () => true) {
    const store = createDragSessionStore();
    const onDrop = vi.fn();
    const onOpenTab = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DragAndDropProvider
        store={store}
        canDrop={canDrop}
        modeFor={copyWhenCtrl}
        describeLocation={(location) => location}
        onDrop={onDrop}
        onOpenTab={onOpenTab}
      >
        {children}
      </DragAndDropProvider>
    );
    const { result, unmount } = renderHook(() => useDragSource(), { wrapper });
    document.body.innerHTML = `
      <div id="tab" role="tab" data-tab-id="tab-2" data-drop-path="/tab-folder"></div>
      <div id="other-tab" role="tab" data-tab-id="tab-3" data-drop-path="/other-folder"></div>
      <div id="list" data-drop-path="/docs"></div>
    `;
    pointedElement = null;
    document.elementFromPoint = vi.fn(() => pointedElement);
    return {
      store,
      onDrop,
      onOpenTab,
      unmount,
      beginDrag: result.current,
      pointAt: (id: string) => {
        pointedElement = document.getElementById(id);
      },
    };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens an inactive tab held under the pointer after 600 ms, even when the pointer stays still", () => {
    const { beginDrag, onOpenTab, pointAt } = setupTabs();
    pointAt("tab");

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS - 1));
    expect(onOpenTab).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(onOpenTab).toHaveBeenCalledWith("tab-2");
  });

  it("restarts the wait when the pointer moves from one tab to another", () => {
    const { beginDrag, onOpenTab, pointAt } = setupTabs();

    pointAt("tab");
    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(400));
    pointAt("other-tab");
    act(() => pointer("pointermove", 120, 40));
    act(() => vi.advanceTimersByTime(400));
    expect(onOpenTab).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(200));
    expect(onOpenTab).toHaveBeenCalledTimes(1);
    expect(onOpenTab).toHaveBeenCalledWith("tab-3");
  });

  it("does not open a tab that does not accept the dragged items", () => {
    const { beginDrag, onOpenTab, pointAt } = setupTabs(() => false);
    pointAt("tab");

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 2));

    expect(onOpenTab).not.toHaveBeenCalled();
  });

  it("drops onto the folder under the pointer after the tab opened, without moving", () => {
    const { beginDrag, onDrop, onOpenTab, pointAt } = setupTabs();
    onOpenTab.mockImplementation(() => {
      document.body.insertAdjacentHTML("beforeend", '<div id="opened" data-drop-path="/opened-folder"></div>');
      pointAt("opened");
    });
    pointAt("tab");

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS));
    act(() => vi.advanceTimersByTime(1));

    expect(document.getElementById("opened")?.getAttribute("data-drop-hover")).toBe("true");
    act(() => pointer("pointerup", 40, 40));
    expect(onDrop).toHaveBeenCalledWith({ paths: ["/a.txt"], targetPath: "/opened-folder", mode: "move" });
  });

  it("opens the tab only once while the pointer stays over it", () => {
    const { beginDrag, onOpenTab, pointAt } = setupTabs();
    pointAt("tab");

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 3));
    act(() => pointer("pointermove", 45, 40));
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 3));

    expect(onOpenTab).toHaveBeenCalledTimes(1);
  });

  it("cancels the hover when the pointer leaves the tab", () => {
    const { beginDrag, onOpenTab, pointAt } = setupTabs();

    pointAt("tab");
    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(300));
    pointAt("list");
    act(() => pointer("pointermove", 40, 90));
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 2));

    expect(onOpenTab).not.toHaveBeenCalled();
  });

  it("cancels the hover on drop and on Escape", () => {
    const { beginDrag, onOpenTab, pointAt } = setupTabs();
    pointAt("tab");

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(300));
    act(() => pointer("pointerup", 40, 40));
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 2));
    expect(onOpenTab).not.toHaveBeenCalled();

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    act(() => vi.advanceTimersByTime(300));
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    act(() => vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 2));
    expect(onOpenTab).not.toHaveBeenCalled();
  });

  it("keeps the drag going after its source unmounted, so a drop still lands", () => {
    const { beginDrag, onDrop, unmount, pointAt } = setupTabs();
    pointAt("list");

    act(() => {
      beginDrag(start, payload);
      pointer("pointermove", 40, 40);
    });
    unmount();
    act(() => pointer("pointerup", 40, 40));

    expect(onDrop).toHaveBeenCalledWith({ paths: ["/a.txt"], targetPath: "/docs", mode: "move" });
  });
});
