import type { DragModifiers } from "./DragAndDropContext";

export function modifiersOf(event: MouseEvent | PointerEvent): DragModifiers {
  return { copyKey: event.ctrlKey || event.metaKey, moveKey: event.shiftKey };
}

/**
 * The modifiers after a key goes down or up, or null when the key is not one of them. The flags of the event cannot
 * be trusted for the key itself: some systems report them as they were before it changed.
 */
export function modifiersAfterKey(event: KeyboardEvent): DragModifiers | null {
  const isDown = event.type === "keydown";
  switch (event.key) {
    case "Control":
      return { copyKey: isDown || event.metaKey, moveKey: event.shiftKey };
    case "Meta":
      return { copyKey: isDown || event.ctrlKey, moveKey: event.shiftKey };
    case "Shift":
      return { copyKey: event.ctrlKey || event.metaKey, moveKey: isDown };
    default:
      return null;
  }
}
