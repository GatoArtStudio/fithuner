import { selectVisibleEntries } from "../directory-browsing";
import type { OpenRequest, OpenRequestsGateway } from "../open-requests";
import type { SettingsStore } from "../settings";
import { selectActiveSession, type WorkspaceStore } from "../workspace";
import type { BrowsingSession } from "./browsing-session";

const COULD_NOT_READ_MESSAGE = "Could not read the folders another application asked for";

interface BindOpenRequestsDependencies {
  workspaceStore: WorkspaceStore<BrowsingSession>;
  settingsStore: SettingsStore;
  gateway: OpenRequestsGateway;
  notifyError: (message: string) => void;
}

interface TabOfSession {
  tabId: string;
  session: BrowsingSession;
}

/**
 * Shows the folders other applications asked for: in the tab that already shows the folder, or in a new one.
 * The entries are selected once the folder has loaded.
 */
export function bindOpenRequests({ workspaceStore, settingsStore, gateway, notifyError }: BindOpenRequestsDependencies) {
  const startSession = selectActiveSession(workspaceStore.getState());
  let isStarted = false;
  let lastTake: Promise<void> = Promise.resolve();

  function tabs(): TabOfSession[] {
    const { workspace, sessions } = workspaceStore.getState();
    return workspace.panes.flatMap((pane) =>
      pane.tabs.map((tab) => ({ tabId: tab.id, session: sessions[tab.sessionId] })),
    );
  }

  function showsFolder(session: BrowsingSession, folder: string): boolean {
    return (
      session.directoryBrowsingStore.getState().listing?.path === folder &&
      !session.searchStore.getState().isOpen &&
      !session.trashViewStore.getState().isOpen
    );
  }

  function tabShowing(folder: string): TabOfSession | undefined {
    const active = selectActiveSession(workspaceStore.getState());
    const candidates = tabs().filter(({ session }) => showsFolder(session, folder));
    return candidates.find(({ session }) => session === active) ?? candidates[0];
  }

  /** Hidden entries stay unselected while hidden files are not shown. */
  function selectEntries(session: BrowsingSession, folder: string, selection: string[]) {
    const directory = session.directoryBrowsingStore;
    if (directory.getState().listing?.path !== folder) return;
    const visiblePaths = new Set(selectVisibleEntries(directory.getState()).map((entry) => entry.path));
    const [first, ...others] = selection.filter((path) => visiblePaths.has(path));
    if (first === undefined) return;
    directory.getState().selectOnly(first);
    for (const path of others) directory.getState().toggleSelection(path);
  }

  async function show(folder: string, selection: string[], reusableSession: BrowsingSession | null) {
    settingsStore.getState().closeSettings();
    const existing = tabShowing(folder);
    if (existing) {
      workspaceStore.getState().activateTab(existing.tabId);
      // The file may be newer than the list, as with a download that just ended.
      if (selection.length > 0) await existing.session.directoryBrowsingStore.getState().refresh();
      selectEntries(existing.session, folder, selection);
      return;
    }

    if (reusableSession) {
      await reusableSession.navigationStore.getState().navigateTo(folder);
      const { error } = reusableSession.directoryBrowsingStore.getState();
      if (error) notifyError(error.message);
      selectEntries(reusableSession, folder, selection);
      return;
    }

    const session = workspaceStore.getState().openTabAt(folder);
    const error = await session.started;
    if (error) notifyError(error.message);
    selectEntries(session, folder, selection);
  }

  async function takeAndShow(reusableSession: BrowsingSession | null) {
    let requests: OpenRequest[];
    try {
      requests = await gateway.take();
    } catch {
      notifyError(COULD_NOT_READ_MESSAGE);
      return;
    }
    let reusable = reusableSession;
    for (const request of requests) {
      if (request.kind === "failed") {
        notifyError(request.message);
        continue;
      }
      await show(request.folder, request.selection, reusable);
      reusable = null;
    }
  }

  /** One at a time, so requests that arrive together keep their order. */
  function enqueue(reusableSession: BrowsingSession | null): Promise<void> {
    lastTake = lastTake.then(() => takeAndShow(reusableSession));
    return lastTake;
  }

  /** Call it once the saved tabs are back. When there were none, the first folder uses the start tab. */
  function start(): Promise<void> {
    isStarted = true;
    const openTabs = tabs();
    const isStartTabAlone = openTabs.length === 1 && openTabs[0].session === startSession;
    return enqueue(isStartTabAlone ? startSession : null);
  }

  /** Restoring the saved tabs replaces the open ones, so requests stay in the backend until `start`. */
  function takeWaiting(): Promise<void> {
    return isStarted ? enqueue(null) : Promise.resolve();
  }

  return { start, takeWaiting };
}
