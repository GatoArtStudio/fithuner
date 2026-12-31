import { useState, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, type ContextMenuItem } from "../../../shared/components/ContextMenu";
import { Icon } from "../../../shared/icons/Icon";
import type { Tab } from "../../domain/entities/tab";
import { tabBarDragLayout, tabShiftPx } from "../../domain/services/tab-drop/tab-drop-layout";
import { findPane } from "../../domain/services/workspace-queries";
import { useTabDragState, useWorkspace } from "../context/WorkspaceContext";
import { useTabDrag } from "../hooks/useTabDrag";
import { PANE_BAR_ATTRIBUTE } from "../hooks/tab-drag-dom";
import styles from "./TabBar.module.css";

/** Matches the gap between tabs in TabBar.module.css. */
const TAB_SPACING_PX = 2;

/** The folder each tab offers as a drop target, or null for a tab that accepts no drops. */
export type TabDropPaths = Readonly<Record<string, string | null>>;

interface TabBarProps {
  paneId: string;
  renderTitle: (tab: Tab) => ReactNode;
  isActivePane?: boolean;
  trailing?: ReactNode;
  dropPaths?: TabDropPaths;
}

interface TabMenu {
  tabId: string;
  x: number;
  y: number;
}

export function TabBar({ paneId, renderTitle, isActivePane = true, trailing, dropPaths }: TabBarProps) {
  const pane = useWorkspace((state) => findPane(state.workspace, paneId));
  const isSplit = useWorkspace((state) => state.workspace.panes.length > 1);
  const isLeftPane = useWorkspace((state) => state.workspace.panes[0]?.id === paneId);
  const activateTab = useWorkspace((state) => state.activateTab);
  const closeTab = useWorkspace((state) => state.closeTab);
  const closeOtherTabs = useWorkspace((state) => state.closeOtherTabs);
  const duplicateTab = useWorkspace((state) => state.duplicateTab);
  const newTab = useWorkspace((state) => state.newTab);
  const moveTabToSide = useWorkspace((state) => state.moveTabToSide);
  const drag = useTabDragState((state) => state.drag);
  const startTabDrag = useTabDrag(paneId);
  const [menu, setMenu] = useState<TabMenu | null>(null);

  if (!pane) return null;
  const tabCount = pane.tabs.length;
  const canClose = tabCount > 1 || isSplit;

  const draggedIndex = drag && drag.sourcePaneId === paneId ? pane.tabs.findIndex((tab) => tab.id === drag.tabId) : -1;
  const layout = drag ? tabBarDragLayout(drag.target, draggedIndex >= 0 ? draggedIndex : null, paneId) : null;
  const slotPx = drag ? drag.tabRect.right - drag.tabRect.left + TAB_SPACING_PX : 0;

  function handleMiddleClick(event: MouseEvent, tabId: string) {
    if (event.button !== 1) return;
    event.preventDefault();
    if (canClose) closeTab(tabId);
  }

  function sideItems(tabId: string): ContextMenuItem[] {
    if (isSplit) {
      return isLeftPane
        ? [{ label: "Move to right side", onSelect: () => moveTabToSide(tabId, "right") }]
        : [{ label: "Move to left side", onSelect: () => moveTabToSide(tabId, "left") }];
    }
    if (tabCount < 2) return [];
    return [
      { label: "Move to left side", onSelect: () => moveTabToSide(tabId, "left") },
      { label: "Move to right side", onSelect: () => moveTabToSide(tabId, "right") },
    ];
  }

  function menuItemsFor(tabId: string): ContextMenuItem[] {
    const items: ContextMenuItem[] = [
      { label: "Duplicate tab", onSelect: () => duplicateTab(tabId) },
      ...sideItems(tabId),
    ];
    const closing: ContextMenuItem[] = [];
    if (canClose) closing.push({ label: "Close tab", shortcut: "Ctrl+W", onSelect: () => closeTab(tabId) });
    if (tabCount > 1) {
      closing.push({ label: "Close other tabs", onSelect: () => closeOtherTabs(tabId) });
    }
    return closing.length > 0 ? [...items, "separator", ...closing] : items;
  }

  return (
    <div
      className={styles.bar}
      data-pane-active={isActivePane}
      data-motion={drag !== null && drag.phase !== "settling" ? "true" : undefined}
      {...{ [PANE_BAR_ATTRIBUTE]: paneId }}
    >
      <div className={styles.tabs} role="tablist" aria-label="Tabs">
        {pane.tabs.map((tab, index) => (
          <div
            key={tab.id}
            role="tab"
            tabIndex={0}
            className={styles.tab}
            data-tab-id={tab.id}
            data-drop-path={dropPaths?.[tab.id] ?? undefined}
            data-drop-blocked={dropPaths?.[tab.id] === null ? "true" : undefined}
            data-dragging={drag?.tabId === tab.id}
            style={layout ? { transform: `translateX(${tabShiftPx(index, layout, slotPx)}px)` } : undefined}
            aria-selected={tab.id === pane.activeTabId}
            onClick={() => activateTab(tab.id)}
            onMouseDown={(event) => event.button === 1 && event.preventDefault()}
            onAuxClick={(event) => handleMiddleClick(event, tab.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              activateTab(tab.id);
              setMenu({ tabId: tab.id, x: event.clientX, y: event.clientY });
            }}
            onPointerDown={(event) => startTabDrag(event, tab.id, renderTitle(tab))}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                activateTab(tab.id);
              }
            }}
          >
            <span className={styles.title}>{renderTitle(tab)}</span>
            {canClose && (
              <button
                type="button"
                className={styles.close}
                aria-label="Close tab"
                tabIndex={-1}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  closeTab(tab.id);
                }}
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className={styles.newTab}
        aria-label="New tab"
        onClick={() => newTab(paneId)}
      >
        <Icon name="plus" size={16} />
      </button>
      {trailing}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItemsFor(menu.tabId)} onClose={() => setMenu(null)} />}
    </div>
  );
}
