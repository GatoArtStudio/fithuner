import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createWorkspaceStore } from "../../application/stores/workspace-store";
import { WorkspaceProvider } from "../context/WorkspaceContext";
import { TabBar } from "./TabBar";

function setup() {
  let counter = 0;
  const store = createWorkspaceStore({
    createSession: () => ({ id: `s${++counter}` }),
    disposeSession: () => {},
    currentPathOf: () => "/home",
  });
  const paneId = store.getState().workspace.panes[0].id;
  render(
    <WorkspaceProvider store={store}>
      <TabBar paneId={paneId} renderTitle={(tab) => `Title ${tab.sessionId}`} />
    </WorkspaceProvider>,
  );
  return { store, paneId };
}

const activeSessionId = (store: ReturnType<typeof setup>["store"]) => {
  const pane = store.getState().workspace.panes[0];
  return pane.tabs.find((tab) => tab.id === pane.activeTabId)?.sessionId;
};

describe("TabBar", () => {
  it("shows the tab titles and marks the active one", () => {
    const { store } = setup();
    act(() => store.getState().newTab());

    const tabs = screen.getAllByRole("tab");

    expect(tabs.map((tab) => tab.textContent)).toEqual(["Title s1", "Title s2"]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
  });

  it("does not offer to close the only tab", () => {
    setup();

    expect(screen.queryByRole("button", { name: "Close tab" })).toBeNull();
  });

  it("opens a new tab with the plus button", () => {
    const { store } = setup();

    fireEvent.click(screen.getByRole("button", { name: "New tab" }));

    expect(store.getState().workspace.panes[0].tabs).toHaveLength(2);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("selects a tab by clicking it", () => {
    const { store } = setup();
    act(() => store.getState().newTab());

    fireEvent.click(screen.getAllByRole("tab")[0]);

    expect(activeSessionId(store)).toBe("s1");
  });

  it("closes a tab with its button without selecting it first", () => {
    const { store } = setup();
    act(() => store.getState().newTab());

    fireEvent.click(screen.getAllByRole("button", { name: "Close tab" })[0]);

    expect(store.getState().workspace.panes[0].tabs.map((tab) => tab.sessionId)).toEqual(["s2"]);
  });

  it("closes a tab with a middle click", () => {
    const { store } = setup();
    act(() => store.getState().newTab());

    fireEvent(screen.getAllByRole("tab")[1], new MouseEvent("auxclick", { bubbles: true, button: 1 }));

    expect(store.getState().workspace.panes[0].tabs.map((tab) => tab.sessionId)).toEqual(["s1"]);
  });

  it("selects a tab with the keyboard", () => {
    const { store } = setup();
    act(() => store.getState().newTab());

    fireEvent.keyDown(screen.getAllByRole("tab")[0], { key: "Enter" });

    expect(activeSessionId(store)).toBe("s1");
  });
});

describe("TabBar drop targets", () => {
  it("marks a tab with a folder as a drop target and a tab without one as blocked", () => {
    const store = createWorkspaceStore({
      createSession: () => ({ id: "s" }),
      disposeSession: () => {},
      currentPathOf: () => "/home",
    });
    const paneId = store.getState().workspace.panes[0].id;
    act(() => store.getState().newTab());
    const [firstTab, secondTab] = store.getState().workspace.panes[0].tabs;
    const barWith = (dropPaths: Record<string, string | null>) => (
      <WorkspaceProvider store={store}>
        <TabBar paneId={paneId} renderTitle={(tab) => tab.sessionId} dropPaths={dropPaths} />
      </WorkspaceProvider>
    );
    const view = render(barWith({ [firstTab.id]: "/docs", [secondTab.id]: null }));

    const [first, second] = screen.getAllByRole("tab");
    expect(first.getAttribute("data-drop-path")).toBe("/docs");
    expect(first.hasAttribute("data-drop-blocked")).toBe(false);
    expect(second.hasAttribute("data-drop-path")).toBe(false);
    expect(second.getAttribute("data-drop-blocked")).toBe("true");

    view.rerender(barWith({ [firstTab.id]: "/docs" }));
    expect(screen.getAllByRole("tab")[1].hasAttribute("data-drop-blocked")).toBe(false);
  });

  it("marks no tab as a drop target without drop paths", () => {
    setup();

    const [tab] = screen.getAllByRole("tab");
    expect(tab.hasAttribute("data-drop-path")).toBe(false);
    expect(tab.hasAttribute("data-drop-blocked")).toBe(false);
  });
});

function mockRect(element: Element, rect: { left: number; top: number; width: number; height: number }) {
  element.getBoundingClientRect = () =>
    ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }) as DOMRect;
}

/** Each bar is 40px high and its section 300px, bars stacked 100px apart; tabs are 100px wide. */
function layOutBars() {
  document.querySelectorAll<HTMLElement>("[data-tab-bar-pane]").forEach((bar, barIndex) => {
    const top = barIndex * 100;
    mockRect(bar, { left: 0, top, width: 400, height: 40 });
    const section = bar.parentElement;
    if (section) mockRect(section, { left: 0, top, width: 400, height: 300 });
    bar.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab, index) => {
      mockRect(tab, { left: index * 100, top, width: 100, height: 40 });
    });
  });
}

function setupSplit() {
  let counter = 0;
  const store = createWorkspaceStore({
    createSession: () => ({ id: `s${++counter}` }),
    disposeSession: () => {},
    currentPathOf: () => "/home",
  });
  act(() => store.getState().newTab());
  act(() => store.getState().toggleSplit());
  const [first, second] = store.getState().workspace.panes;
  render(
    <WorkspaceProvider store={store}>
      <TabBar paneId={first.id} renderTitle={(tab) => `Title ${tab.sessionId}`} />
      <TabBar paneId={second.id} renderTitle={(tab) => `Title ${tab.sessionId}`} />
    </WorkspaceProvider>,
  );
  layOutBars();
  return { store, firstPaneId: first.id, secondPaneId: second.id };
}

const sessionsOf = (store: ReturnType<typeof setup>["store"]) =>
  store.getState().workspace.panes.map((pane) => pane.tabs.map((tab) => tab.sessionId));

describe("TabBar context menu", () => {
  const menuLabels = () => within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent);

  it("offers duplicate, the side moves, close and close others on a tab", () => {
    const { store } = setup();
    act(() => store.getState().newTab());

    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);

    expect(menuLabels().map((label) => label?.replace(/Ctrl\+W/, ""))).toEqual([
      "Duplicate tab",
      "Move to left side",
      "Move to right side",
      "Close tab",
      "Close other tabs",
    ]);
  });

  it("only offers duplicate for the only tab", () => {
    setup();

    fireEvent.contextMenu(screen.getByRole("tab"));

    expect(menuLabels()).toEqual(["Duplicate tab"]);
  });

  it("duplicates the tab next to the original", () => {
    const { store } = setup();
    act(() => store.getState().newTab());
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);

    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate tab" }));

    expect(store.getState().workspace.panes[0].tabs.map((tab) => tab.sessionId)).toEqual(["s1", "s3", "s2"]);
  });

  it("closes the other tabs", () => {
    const { store } = setup();
    act(() => store.getState().newTab());
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);

    fireEvent.click(screen.getByRole("menuitem", { name: "Close other tabs" }));

    expect(store.getState().workspace.panes[0].tabs.map((tab) => tab.sessionId)).toEqual(["s1"]);
  });

  it("offers only the opposite side when split", () => {
    const { store } = setup();
    act(() => store.getState().toggleSplit());

    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);
    expect(screen.queryByRole("menuitem", { name: "Move to left side" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to right side" }));

    expect(sessionsOf(store)).toEqual([["s2", "s1"]]);
  });
});

describe("TabBar drag", () => {
  it("reorders a tab on release, not while dragging", () => {
    const { store } = setup();
    act(() => store.getState().newTab());
    layOutBars();
    const [first] = screen.getAllByRole("tab");

    fireEvent.pointerDown(first, { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(first, { clientX: 180, clientY: 20 });
    expect(sessionsOf(store)).toEqual([["s1", "s2"]]);

    fireEvent.pointerUp(first, { clientX: 180, clientY: 20 });
    expect(sessionsOf(store)).toEqual([["s2", "s1"]]);
  });

  it("returns the tab when Escape is pressed during the drag", () => {
    const { store } = setup();
    act(() => store.getState().newTab());
    const [first] = screen.getAllByRole("tab");

    fireEvent.pointerDown(first, { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(first, { clientX: 180, clientY: 20 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(first, { clientX: 180, clientY: 20 });
    fireEvent.click(first);

    expect(sessionsOf(store)).toEqual([["s1", "s2"]]);
    expect(activeSessionId(store)).toBe("s2");
  });

  it("drops the drag when the window loses focus", () => {
    const { store } = setup();
    act(() => store.getState().newTab());
    const [first] = screen.getAllByRole("tab");

    fireEvent.pointerDown(first, { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(first, { clientX: 180, clientY: 20 });
    fireEvent.blur(window);
    fireEvent.pointerUp(first, { clientX: 180, clientY: 20 });

    expect(sessionsOf(store)).toEqual([["s1", "s2"]]);
  });

  it("does not reorder on a plain click", () => {
    const { store } = setup();
    act(() => store.getState().newTab());
    const tabs = screen.getAllByRole("tab");

    fireEvent.pointerDown(tabs[0], { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(tabs[0], { clientX: 52, clientY: 20 });
    fireEvent.pointerUp(tabs[0], { clientX: 52, clientY: 20 });

    expect(sessionsOf(store)).toEqual([["s1", "s2"]]);
  });

  it("drops a tab on the other pane's bar at the position under the pointer", () => {
    const { store } = setupSplit();
    const [firstTab] = screen.getAllByRole("tab");

    fireEvent.pointerDown(firstTab, { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(firstTab, { clientX: 250, clientY: 120 });
    fireEvent.pointerUp(firstTab, { clientX: 250, clientY: 120 });

    expect(sessionsOf(store)).toEqual([["s2"], ["s3", "s1"]]);
  });

  it("does not split the view with the only tab", () => {
    const { store } = setup();
    layOutBars();
    const [onlyTab] = screen.getAllByRole("tab");

    fireEvent.pointerDown(onlyTab, { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(onlyTab, { clientX: 350, clientY: 200 });
    fireEvent.pointerUp(onlyTab, { clientX: 350, clientY: 200 });

    expect(store.getState().workspace.panes).toHaveLength(1);
    expect(sessionsOf(store)).toEqual([["s1"]]);
  });

  it("splits the view with the tab on the side of the half under the pointer", () => {
    const { store } = setup();
    act(() => store.getState().newTab());
    layOutBars();
    const [firstTab] = screen.getAllByRole("tab");

    fireEvent.pointerDown(firstTab, { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(firstTab, { clientX: 350, clientY: 200 });
    fireEvent.pointerUp(firstTab, { clientX: 350, clientY: 200 });

    expect(sessionsOf(store)).toEqual([["s2"], ["s1"]]);
    expect(store.getState().workspace.activePaneId).toBe(store.getState().workspace.panes[1].id);
    expect(store.getState().workspace.splitRatio).toBe(0.5);
  });

  it("releases the text selection block when unmounted during a drag", () => {
    const store = createWorkspaceStore({
      createSession: () => ({ id: "s1" }),
      disposeSession: () => {},
      currentPathOf: () => "/home",
    });
    const view = render(
      <WorkspaceProvider store={store}>
        <TabBar paneId={store.getState().workspace.panes[0].id} renderTitle={(tab) => tab.sessionId} />
      </WorkspaceProvider>,
    );
    act(() => store.getState().newTab());
    const [firstTab] = screen.getAllByRole("tab");

    fireEvent.pointerDown(firstTab, { button: 0, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(firstTab, { clientX: 180, clientY: 20 });
    expect(document.documentElement.getAttribute("data-pointer-dragging")).toBe("true");
    view.unmount();

    expect(document.documentElement.hasAttribute("data-pointer-dragging")).toBe(false);
  });
});
