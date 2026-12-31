import { afterEach, describe, expect, it, vi } from "vitest";
import { createDragSessionStore } from "./drag-session-store";
import { createReturningDrag } from "./returning-drag";

const files = { paths: ["/a.txt"], label: "a.txt" };
const position = { x: 40, y: 50 };

function setup(canDrop = true) {
  document.body.innerHTML = '<div id="folder" data-drop-path="/docs"></div>';
  const folder = document.getElementById("folder");
  document.elementFromPoint = vi.fn(() => folder);
  const store = createDragSessionStore();
  const onDrop = vi.fn();
  const drag = createReturningDrag({
    store,
    canDrop: () => canDrop,
    modeFor: (_paths, _target, keys) => (keys.copyKey ? "copy" : "move"),
    onDrop,
  });
  return { store, onDrop, drag, folder };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createReturningDrag", () => {
  it("leaves files of other applications to others", () => {
    const { store, drag } = setup();

    expect(drag.handle({ type: "over", position })).toBe(false);
    expect(store.getState().session).toBeNull();
  });

  it("shows and drops its own files as a drag that never left, once", () => {
    const { store, onDrop, drag, folder } = setup();
    drag.begin(files);

    expect(drag.handle({ type: "enter", position })).toBe(true);
    expect(store.getState().session).toEqual({ label: "a.txt", itemCount: 1, ...position, hoverPath: "/docs", mode: "move" });
    expect(folder?.hasAttribute("data-drop-hover")).toBe(true);

    expect(drag.handle({ type: "drop", position })).toBe(true);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith({ paths: ["/a.txt"], targetPath: "/docs", mode: "move" });
    expect(store.getState().session).toBeNull();
    expect(folder?.hasAttribute("data-drop-hover")).toBe(false);
    expect(drag.handle({ type: "over", position })).toBe(false);
  });

  it("follows the keys with the pointer still", () => {
    const { store, onDrop, drag } = setup();
    drag.begin(files);
    drag.handle({ type: "over", position });

    drag.setModifiers({ copyKey: true, moveKey: false });
    expect(store.getState().session?.mode).toBe("copy");

    drag.handle({ type: "drop", position });
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ mode: "copy" }));
  });

  it("hides the label when it leaves again, and is still its own drag when it comes back", () => {
    const { store, drag } = setup();
    drag.begin(files);
    drag.handle({ type: "over", position });

    drag.handle({ type: "leave" });
    expect(store.getState().session).toBeNull();
    expect(drag.handle({ type: "over", position })).toBe(true);
    expect(store.getState().session).not.toBeNull();
  });

  it("drops nothing where the files are not accepted", () => {
    const { onDrop, drag } = setup(false);
    drag.begin(files);

    expect(drag.handle({ type: "drop", position })).toBe(true);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("forgets the files when the system drag ends", () => {
    const { store, drag } = setup();
    drag.begin(files);
    drag.handle({ type: "over", position });

    drag.end();

    expect(store.getState().session).toBeNull();
    expect(drag.handle({ type: "drop", position })).toBe(false);
  });
});
