import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreNextPointerDown } from "./restore-next-pointer-down";

const onPointerDown = vi.fn();

beforeEach(() => {
  onPointerDown.mockClear();
  document.body.addEventListener("pointerdown", onPointerDown);
});

afterEach(() => {
  document.body.removeEventListener("pointerdown", onPointerDown);
});

function press() {
  document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 7, ctrlKey: true }));
}

describe("restoreNextPointerDown", () => {
  it("adds the missing pointerdown to the first press only", () => {
    restoreNextPointerDown();

    press();
    press();

    expect(onPointerDown).toHaveBeenCalledTimes(1);
    expect(onPointerDown.mock.calls[0][0]).toMatchObject({ clientX: 7, ctrlKey: true, button: 0 });
  });

  it("adds nothing when the press has its own pointerdown", () => {
    restoreNextPointerDown();

    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    press();

    expect(onPointerDown).toHaveBeenCalledTimes(1);
  });
});
