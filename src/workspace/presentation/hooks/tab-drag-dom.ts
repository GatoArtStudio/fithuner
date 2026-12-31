import {
  sideAreas,
  type DropArea,
  type Rect,
  type TabBarGeometry,
} from "../../domain/services/tab-drop/tab-drop-target";

export const PANE_BAR_ATTRIBUTE = "data-tab-bar-pane";
export const TAB_DRAG_COPY_ATTRIBUTE = "data-tab-drag-copy";
const TAB_ID_ATTRIBUTE = "data-tab-id";

export interface TabBarMeasure {
  geometry: TabBarGeometry;
  contentRect: Rect;
  tabList: HTMLElement | null;
  startScrollLeft: number;
}

export function rectOf(element: Element): Rect {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
}

export function tabRectOf(tabId: string): Rect | null {
  const element = document.querySelector(`[${TAB_ID_ATTRIBUTE}="${tabId}"]`);
  return element ? rectOf(element) : null;
}

/** The floating copy is written directly, so that moving the pointer does not re-render the workspace. */
export function moveCopyBy(dx: number, dy: number) {
  const copy = document.querySelector<HTMLElement>(`[${TAB_DRAG_COPY_ATTRIBUTE}]`);
  if (copy) copy.style.transform = `translate(${dx}px, ${dy}px)`;
}

/** Measures every tab bar at rest, before the tabs move. The dragged tab is left out of the middles. */
export function measureTabBars(draggedTabId: string): TabBarMeasure[] {
  return Array.from(document.querySelectorAll<HTMLElement>(`[${PANE_BAR_ATTRIBUTE}]`)).flatMap((bar) => {
    const paneId = bar.getAttribute(PANE_BAR_ATTRIBUTE);
    if (paneId === null) return [];
    const barRect = rectOf(bar);
    const sectionBottom = bar.parentElement ? rectOf(bar.parentElement).bottom : barRect.bottom;
    const tabs = Array.from(bar.querySelectorAll<HTMLElement>('[role="tab"]')).filter(
      (tab) => tab.dataset.tabId !== draggedTabId,
    );
    const restingMiddles = tabs.map((tab) => {
      const rect = rectOf(tab);
      return (rect.left + rect.right) / 2;
    });
    const tabList = bar.querySelector<HTMLElement>('[role="tablist"]');
    return [
      {
        geometry: { ...barRect, paneId, restingMiddles, scrollOffset: 0 },
        contentRect: { left: barRect.left, right: barRect.right, top: barRect.bottom, bottom: sectionBottom },
        tabList,
        startScrollLeft: tabList?.scrollLeft ?? 0,
      },
    ];
  });
}

/** The bar as it is now: the middles are the same, but the tab list may have scrolled since the drag started. */
export function currentTabBarGeometry(measure: TabBarMeasure): TabBarGeometry {
  const scrolled = (measure.tabList?.scrollLeft ?? measure.startScrollLeft) - measure.startScrollLeft;
  return { ...measure.geometry, scrollOffset: scrolled };
}

/** A split takes a drop on the other pane as a whole; a single pane takes it on either half. */
export function measureDropAreas(
  bars: readonly TabBarMeasure[],
  sourcePaneId: string,
  isSplit: boolean,
  hasSeveralTabs: boolean,
): DropArea[] {
  if (isSplit) {
    return bars
      .filter((bar) => bar.geometry.paneId !== sourcePaneId)
      .map((bar) => ({ rect: bar.contentRect, target: { type: "pane", paneId: bar.geometry.paneId } }));
  }
  const source = bars.find((bar) => bar.geometry.paneId === sourcePaneId);
  return source && hasSeveralTabs ? sideAreas(source.contentRect) : [];
}
