import { describe, expect, it, vi } from "vitest";
import type { FileEntry } from "../directory-browsing";
import { createSettingsStore } from "../settings";
import { createWorkspaceStore, selectActiveSession } from "../workspace";
import type { OpenRequest, OpenRequestsGateway } from "../open-requests";
import { bindOpenRequests } from "./bind-open-requests";
import { createBrowsingSessionFactory, type BrowsingSession } from "./browsing-session";

function fileEntry(path: string, overrides: Partial<FileEntry> = {}): FileEntry {
  return {
    name: path.slice(path.lastIndexOf("/") + 1),
    path,
    kind: "file",
    isSymlink: false,
    isHidden: false,
    sizeInBytes: 0,
    modifiedAtMillis: null,
    ...overrides,
  };
}

function setup(listings: Record<string, FileEntry[]> = {}) {
  const settingsStore = createSettingsStore({
    gateway: { loadSettings: vi.fn(), saveSettings: vi.fn().mockImplementation(async (saved) => saved) },
    notifyError: vi.fn(),
  });
  const listDirectory = vi.fn().mockImplementation(async (path?: string) => {
    const folder = path ?? "/home";
    if (folder === "/missing") throw { kind: "notFound", message: "This folder is gone" };
    return { path: folder, parentPath: null, entries: listings[folder] ?? [] };
  });
  const createSession = createBrowsingSessionFactory({
    settingsStore,
    directoryGateway: { listDirectory },
    searchGateway: { startSearch: vi.fn(), cancelSearch: vi.fn(), subscribe: vi.fn() },
  });
  const workspaceStore = createWorkspaceStore<BrowsingSession>({
    createSession,
    disposeSession: (session) => session.dispose(),
    currentPathOf: (session) => session.directoryBrowsingStore.getState().listing?.path,
  });
  const gateway: OpenRequestsGateway = { take: vi.fn().mockResolvedValue([]), subscribe: vi.fn() };
  const notifyError = vi.fn();
  const binder = bindOpenRequests({ workspaceStore, settingsStore, gateway, notifyError });
  const startupSession = () => Object.values(workspaceStore.getState().sessions)[0];
  const activeSession = () => selectActiveSession(workspaceStore.getState());
  const sessionCount = () => Object.keys(workspaceStore.getState().sessions).length;
  const openFolders = () => {
    const { workspace, sessions } = workspaceStore.getState();
    return workspace.panes.flatMap((pane) =>
      pane.tabs.map((tab) => sessions[tab.sessionId].directoryBrowsingStore.getState().listing?.path),
    );
  };
  return { openFolders, settingsStore, workspaceStore, gateway, notifyError, binder, startupSession, activeSession, sessionCount };
}

/** The window after startup, with nothing waiting. */
async function startupLoaded(harness: ReturnType<typeof setup>) {
  await harness.binder.start();
  await vi.waitFor(() => expect(harness.startupSession().directoryBrowsingStore.getState().listing?.path).toBe("/home"));
}

function show(folder: string, selection: string[] = []): OpenRequest {
  return { kind: "show", folder, selection };
}

describe("bindOpenRequests", () => {
  it("opens a folder in a new tab when the tabs in use show other folders", async () => {
    const harness = setup();
    await startupLoaded(harness);
    await harness.startupSession().navigationStore.getState().navigateTo("/data");
    harness.gateway.take = vi.fn().mockResolvedValue([show("/docs")]);

    await harness.binder.takeWaiting();

    expect(harness.sessionCount()).toBe(2);
    expect(harness.activeSession().directoryBrowsingStore.getState().listing?.path).toBe("/docs");
  });

  it("uses the start tab for the first folder when no tabs were restored, and new tabs for the rest", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.gateway.take = vi.fn().mockResolvedValue([show("/docs"), show("/music")]);

    await harness.binder.start();

    expect(harness.openFolders()).toEqual(["/docs", "/music"]);
  });

  it("keeps the restored tabs and adds a new one", async () => {
    const harness = setup();
    harness.workspaceStore.getState().restoreLayout({
      panes: [{ paths: ["/work"], activeIndex: 0 }],
      activePaneIndex: 0,
      splitRatio: 0.5,
    });
    await vi.waitFor(() => expect(harness.openFolders()).toEqual(["/work"]));
    harness.gateway.take = vi.fn().mockResolvedValue([show("/docs")]);

    await harness.binder.start();

    expect(harness.openFolders()).toEqual(["/work", "/docs"]);
  });

  it("leaves the requests waiting until the saved tabs are back", async () => {
    const harness = setup();

    await harness.binder.takeWaiting();

    expect(harness.gateway.take).not.toHaveBeenCalled();
  });

  it("finds a file that is newer than the open list", async () => {
    const listings: Record<string, FileEntry[]> = { "/home": [] };
    const harness = setup(listings);
    await startupLoaded(harness);
    listings["/home"] = [fileEntry("/home/new.zip")];
    harness.gateway.take = vi.fn().mockResolvedValue([show("/home", ["/home/new.zip"])]);

    await harness.binder.takeWaiting();

    expect(harness.sessionCount()).toBe(1);
    expect(harness.activeSession().directoryBrowsingStore.getState().selectedPaths).toEqual(["/home/new.zip"]);
  });

  it("keeps the order of requests that arrive together", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.gateway.take = vi.fn().mockResolvedValueOnce([show("/docs")]).mockResolvedValueOnce([show("/music")]);

    await Promise.all([harness.binder.takeWaiting(), harness.binder.takeWaiting()]);

    expect(harness.openFolders()).toEqual(["/home", "/docs", "/music"]);
    expect(harness.activeSession().directoryBrowsingStore.getState().listing?.path).toBe("/music");
  });

  it("activates the tab that already shows the folder instead of opening another", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.workspaceStore.getState().newTab();
    const docsSession = harness.activeSession();
    await docsSession.navigationStore.getState().navigateTo("/docs");
    harness.workspaceStore.getState().activateTab(harness.workspaceStore.getState().workspace.panes[0].tabs[0].id);
    harness.gateway.take = vi.fn().mockResolvedValue([show("/docs")]);

    await harness.binder.takeWaiting();

    expect(harness.sessionCount()).toBe(2);
    expect(harness.activeSession().id).toBe(docsSession.id);
  });

  it("selects the requested entries once the folder has loaded and skips hidden ones", async () => {
    const harness = setup({
      "/docs": [
        fileEntry("/docs/a.txt"),
        fileEntry("/docs/b.txt"),
        fileEntry("/docs/.env", { isHidden: true }),
      ],
    });
    await startupLoaded(harness);
    harness.gateway.take = vi.fn().mockResolvedValue([show("/docs", ["/docs/a.txt", "/docs/.env", "/docs/b.txt"])]);

    await harness.binder.takeWaiting();

    expect(harness.activeSession().directoryBrowsingStore.getState().selectedPaths).toEqual(["/docs/a.txt", "/docs/b.txt"]);
  });

  it("shows a failure as an error message and opens nothing for it", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.gateway.take = vi.fn().mockResolvedValue([{ kind: "failed", message: "report.pdf no longer exists." }]);

    await harness.binder.takeWaiting();

    expect(harness.notifyError).toHaveBeenCalledWith("report.pdf no longer exists.");
    expect(harness.sessionCount()).toBe(1);
  });

  it("tells the person when the folder cannot be opened", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.gateway.take = vi.fn().mockResolvedValue([show("/missing")]);

    await harness.binder.takeWaiting();

    expect(harness.notifyError).toHaveBeenCalledWith("This folder is gone");
  });

  it("opens the requests that were waiting when the app started, once", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.gateway.take = vi.fn().mockResolvedValueOnce([show("/docs")]).mockResolvedValue([]);

    await harness.binder.takeWaiting();
    await harness.binder.takeWaiting();

    expect(harness.activeSession().directoryBrowsingStore.getState().listing?.path).toBe("/docs");
    expect(harness.gateway.take).toHaveBeenCalledTimes(2);
  });

  it("closes the settings view so the folder is seen", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.settingsStore.getState().openSettings();
    harness.gateway.take = vi.fn().mockResolvedValue([show("/docs")]);

    await harness.binder.takeWaiting();

    expect(harness.settingsStore.getState().isOpen).toBe(false);
  });

  it("reports that the requests could not be read", async () => {
    const harness = setup();
    await startupLoaded(harness);
    harness.gateway.take = vi.fn().mockRejectedValue(new Error("no backend"));

    await harness.binder.takeWaiting();

    expect(harness.notifyError).toHaveBeenCalledWith("Could not read the folders another application asked for");
  });
});
