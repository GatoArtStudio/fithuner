import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useWorkspace, type Tab, type TabDropPaths } from "../workspace";
import type { BrowsingSession } from "./browsing-session";
import { tabDropPathOf } from "./tab-drop-paths";

interface TabSession {
  tabId: string;
  session: BrowsingSession;
}

const NO_TABS: Tab[] = [];

/** The drop folder of every tab of a pane. Updates when a tab's folder, its listing or the trash view changes. */
export function useTabDropPaths(paneId: string): TabDropPaths {
  const tabs = useWorkspace((state) => state.workspace.panes.find((pane) => pane.id === paneId)?.tabs ?? NO_TABS);
  const sessions = useWorkspace<BrowsingSession, Record<string, BrowsingSession>>((state) => state.sessions);
  const tabSessions = useMemo<TabSession[]>(
    () =>
      tabs.flatMap((tab) => {
        const session = sessions[tab.sessionId];
        return session ? [{ tabId: tab.id, session }] : [];
      }),
    [tabs, sessions],
  );

  const subscribe = useCallback(
    (onChange: () => void) => {
      const unsubscribes = tabSessions.flatMap(({ session }) => [
        session.directoryBrowsingStore.subscribe(onChange),
        session.trashViewStore.subscribe(onChange),
      ]);
      return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    },
    [tabSessions],
  );

  // A string compares by value, so the snapshot does not change between reads and React does not loop.
  const getSnapshot = useCallback(
    () => JSON.stringify(tabSessions.map(({ tabId, session }) => [tabId, tabDropPathOf(session)])),
    [tabSessions],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  return useMemo(() => {
    const entries = JSON.parse(snapshot) as [string, string | null][];
    return Object.fromEntries(entries);
  }, [snapshot]);
}
