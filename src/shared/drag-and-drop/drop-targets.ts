const DROP_PATH_ATTRIBUTE = "data-drop-path";
const DROP_HOVER_ATTRIBUTE = "data-drop-hover";
const DROP_BLOCKED_ATTRIBUTE = "data-drop-blocked";
const TAB_ID_ATTRIBUTE = "data-tab-id";

type DropMarker = { path: string } | "blocked" | null;

/**
 * The nearest marker wins. A tab inside a blocked area (the trash pane) is still a target of its own,
 * and a blocked tab does not fall back to the folder of the active tab.
 */
function nearestDropMarker(x: number, y: number): DropMarker {
  let element: Element | null = document.elementFromPoint(x, y);
  while (element !== null) {
    const path = element.getAttribute(DROP_PATH_ATTRIBUTE);
    if (path !== null) return { path };
    if (element.hasAttribute(DROP_BLOCKED_ATTRIBUTE)) return "blocked";
    element = element.parentElement;
  }
  return null;
}

export function findDropTargetAt(x: number, y: number): string | null {
  const marker = nearestDropMarker(x, y);
  return typeof marker === "object" && marker !== null ? marker.path : null;
}

/** True over an area that must not receive drops even when a folder is open behind it. */
export function isDropBlockedAt(x: number, y: number): boolean {
  return nearestDropMarker(x, y) === "blocked";
}

/** The tab under a point, so a drag held over it can open it. */
export function findTabIdAt(x: number, y: number): string | null {
  return document.elementFromPoint(x, y)?.closest(`[${TAB_ID_ATTRIBUTE}]`)?.getAttribute(TAB_ID_ATTRIBUTE) ?? null;
}

export function highlightDropTarget(path: string | null) {
  document.querySelectorAll(`[${DROP_HOVER_ATTRIBUTE}]`).forEach((element) => {
    element.removeAttribute(DROP_HOVER_ATTRIBUTE);
  });
  if (path === null) return;
  document.querySelectorAll(`[${DROP_PATH_ATTRIBUTE}]`).forEach((element) => {
    if (element.getAttribute(DROP_PATH_ATTRIBUTE) === path) {
      element.setAttribute(DROP_HOVER_ATTRIBUTE, "true");
    }
  });
}
