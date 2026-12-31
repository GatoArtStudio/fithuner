/**
 * Call it when a system drag ends. The page never learns that the button was released, so WebKitGTK sends the next
 * press as a mousedown without its pointerdown, and nothing could be dragged on the first try.
 */
export function restoreNextPointerDown() {
  function stop() {
    window.removeEventListener("pointerdown", stop, true);
    window.removeEventListener("mousedown", restore, true);
  }

  function restore(event: MouseEvent) {
    stop();
    event.target?.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerType: "mouse",
        isPrimary: true,
        button: event.button,
        buttons: event.buttons,
        clientX: event.clientX,
        clientY: event.clientY,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      }),
    );
  }

  window.addEventListener("pointerdown", stop, true);
  window.addEventListener("mousedown", restore, true);
}
