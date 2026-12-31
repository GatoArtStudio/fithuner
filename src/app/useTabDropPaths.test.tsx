import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createDirectoryBrowsingStore, type DirectoryGateway } from "../directory-browsing";
import { createTrashViewStore } from "../trash-bin";
import { createWorkspaceStore, WorkspaceProvider } from "../workspace";
import type { BrowsingSession } from "./browsing-session";
import { useTabDropPaths } from "./useTabDropPaths";

function setup() {
  let counter = 0;
  const store = createWorkspaceStore<BrowsingSession>({
    createSession: () => {
      counter += 1;
      // The drop paths read only these two stores, so the rest of the session is left out.
      const session = {
        id: `session-${counter}`,
        directoryBrowsingStore: createDirectoryBrowsingStore({ listDirectory: vi.fn() } as unknown as DirectoryGateway),
        trashViewStore: createTrashViewStore(),
      };
      return session as unknown as BrowsingSession;
    },
    disposeSession: () => {},
    currentPathOf: () => undefined,
  });
  const paneId = store.getState().workspace.panes[0].id;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <WorkspaceProvider store={store}>{children}</WorkspaceProvider>
  );
  const sessionOfTab = (index: number) => {
    const pane = store.getState().workspace.panes[0];
    return store.getState().sessions[pane.tabs[index].sessionId];
  };
  const tabIds = () => store.getState().workspace.panes[0].tabs.map((tab) => tab.id);
  return { store, paneId, wrapper, sessionOfTab, tabIds };
}

const listingOf = (path: string) => ({ path, parentPath: null, entries: [] });

describe("useTabDropPaths", () => {
  it("gives each tab its listed folder, and null while a tab lists nothing", () => {
    const { store, paneId, wrapper, sessionOfTab, tabIds } = setup();
    act(() => store.getState().newTab());
    sessionOfTab(0).directoryBrowsingStore.setState({ listing: listingOf("/docs") });

    const { result } = renderHook(() => useTabDropPaths(paneId), { wrapper });

    expect(result.current).toEqual({ [tabIds()[0]]: "/docs", [tabIds()[1]]: null });
  });

  it("gives null for a tab whose trash is open and keeps the other tabs", () => {
    const { store, paneId, wrapper, sessionOfTab, tabIds } = setup();
    act(() => store.getState().newTab());
    sessionOfTab(0).directoryBrowsingStore.setState({ listing: listingOf("/docs") });
    sessionOfTab(1).directoryBrowsingStore.setState({ listing: listingOf("/other") });
    const { result } = renderHook(() => useTabDropPaths(paneId), { wrapper });

    act(() => sessionOfTab(0).trashViewStore.getState().open());
    expect(result.current).toEqual({ [tabIds()[0]]: null, [tabIds()[1]]: "/other" });

    act(() => sessionOfTab(0).trashViewStore.getState().close());
    expect(result.current[tabIds()[0]]).toBe("/docs");
  });

  it("updates when the folder of a tab changes", () => {
    const { paneId, wrapper, sessionOfTab, tabIds } = setup();
    const { result } = renderHook(() => useTabDropPaths(paneId), { wrapper });

    act(() => sessionOfTab(0).directoryBrowsingStore.setState({ listing: listingOf("/music") }));
    expect(result.current[tabIds()[0]]).toBe("/music");

    act(() => sessionOfTab(0).directoryBrowsingStore.setState({ listing: null }));
    expect(result.current[tabIds()[0]]).toBeNull();
  });

  it("returns the same object while nothing changes", () => {
    const { paneId, wrapper, sessionOfTab } = setup();
    sessionOfTab(0).directoryBrowsingStore.setState({ listing: listingOf("/docs") });
    const { result, rerender } = renderHook(() => useTabDropPaths(paneId), { wrapper });
    const first = result.current;

    act(() => sessionOfTab(0).directoryBrowsingStore.setState({ selectedPaths: ["/docs/a.txt"] }));
    rerender();

    expect(result.current).toBe(first);
  });
});
