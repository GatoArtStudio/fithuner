import { describe, expect, it, vi } from "vitest";
import { createDirectoryBrowsingStore, selectTabLocation, type DirectoryGateway } from "../directory-browsing";
import { createSettingsStore } from "../settings";
import { layoutOf, type Workspace } from "../workspace";
import { createBrowsingSessionFactory, type BrowsingSession } from "./browsing-session";
import { markConnectionTabsDisconnected, reopenConnectionTabs, withConnectionLossReported } from "./remote-tabs";

const SERVER_FOLDER = "remote://abc/var/www";

function setup(listDirectory: DirectoryGateway["listDirectory"]) {
  const settingsStore = createSettingsStore({
    gateway: { loadSettings: vi.fn(), saveSettings: vi.fn().mockImplementation(async (saved) => saved) },
    notifyError: vi.fn(),
  });
  const directoryGateway: DirectoryGateway = { listDirectory: vi.fn(listDirectory) };
  const createSession = createBrowsingSessionFactory({
    settingsStore,
    directoryGateway,
    searchGateway: { startSearch: vi.fn(), cancelSearch: vi.fn(), subscribe: vi.fn() },
  });
  return { createSession, directoryGateway };
}

const notConnected = async () => Promise.reject({ kind: "notConnected", message: "Not connected" });

async function settled() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("a restored server tab", () => {
  it("stays disconnected and never falls back to the home folder", async () => {
    const { createSession, directoryGateway } = setup(async (path) => {
      if (path === SERVER_FOLDER) return notConnected();
      return { path: path ?? "/home/ana", parentPath: null, entries: [] };
    });

    const session = createSession(SERVER_FOLDER);
    await settled();

    const directory = session.directoryBrowsingStore.getState();
    expect(directory.listing).toBeNull();
    expect(directory.disconnectedPath).toBe(SERVER_FOLDER);
    expect(directoryGateway.listDirectory).not.toHaveBeenCalledWith(undefined);
    expect(directoryGateway.listDirectory).not.toHaveBeenCalledWith("/home/ana");
  });

  it("counts the disconnected folder as a visit in the history", async () => {
    const { createSession } = setup(notConnected);

    const session = createSession(SERVER_FOLDER);
    await settled();

    expect(session.navigationStore.getState().history.paths).toEqual([SERVER_FOLDER]);
  });

  it("keeps its place in the saved layout while disconnected", async () => {
    const { createSession } = setup(notConnected);
    const session = createSession(SERVER_FOLDER);
    await settled();
    const sessions: Record<string, BrowsingSession> = { [session.id]: session };
    const workspace: Workspace = {
      panes: [{ id: "pane-1", tabs: [{ id: "tab-1", sessionId: session.id }], activeTabId: "tab-1" }],
      activePaneId: "pane-1",
      splitRatio: 0.5,
    } as unknown as Workspace;

    const layout = layoutOf(workspace, (sessionId) => {
      const directory = sessions[sessionId]?.directoryBrowsingStore.getState();
      return directory && (selectTabLocation(directory) ?? undefined);
    });

    expect(layout?.panes[0].paths).toEqual([SERVER_FOLDER]);
  });
});

describe("markConnectionTabsDisconnected", () => {
  it("turns only the tabs of that server into disconnected ones", async () => {
    const listDirectory: DirectoryGateway["listDirectory"] = async (path) => ({
      path: path ?? "/home/ana",
      parentPath: null,
      entries: [],
    });
    const serverTab = createDirectoryBrowsingStore({ listDirectory });
    const otherServerTab = createDirectoryBrowsingStore({ listDirectory });
    const localTab = createDirectoryBrowsingStore({ listDirectory });
    await serverTab.getState().openDirectory(SERVER_FOLDER);
    await otherServerTab.getState().openDirectory("remote://xyz/srv");
    await localTab.getState().openDirectory("/home/ana");
    const sessions = {
      one: { id: "one", directoryBrowsingStore: serverTab } as unknown as BrowsingSession,
      two: { id: "two", directoryBrowsingStore: otherServerTab } as unknown as BrowsingSession,
      three: { id: "three", directoryBrowsingStore: localTab } as unknown as BrowsingSession,
    };

    markConnectionTabsDisconnected(sessions, "abc");

    expect(serverTab.getState()).toMatchObject({ listing: null, disconnectedPath: SERVER_FOLDER });
    expect(otherServerTab.getState().listing?.path).toBe("remote://xyz/srv");
    expect(localTab.getState().listing?.path).toBe("/home/ana");
  });
});

describe("reopenConnectionTabs", () => {
  it("reloads the disconnected tabs of the server that just opened, and no other", async () => {
    const listDirectory = vi.fn(async (path?: string) => ({ path: path ?? "/", parentPath: null, entries: [] }));
    const reopened = createDirectoryBrowsingStore({ listDirectory });
    reopened.getState().markDisconnected(SERVER_FOLDER);
    const other = createDirectoryBrowsingStore({ listDirectory });
    other.getState().markDisconnected("remote://xyz/srv");
    const sessions = {
      one: { id: "one", directoryBrowsingStore: reopened } as unknown as BrowsingSession,
      two: { id: "two", directoryBrowsingStore: other } as unknown as BrowsingSession,
    };

    reopenConnectionTabs(sessions, "abc");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(reopened.getState().listing?.path).toBe(SERVER_FOLDER);
    expect(listDirectory).not.toHaveBeenCalledWith("remote://xyz/srv");
  });
});

describe("withConnectionLossReported", () => {
  function previewGateway() {
    return {
      readText: vi.fn(async () => null),
      readImage: vi.fn(async () => new ArrayBuffer(0)),
      summarizeFolder: vi.fn(),
      assetUrl: (path: string) => path,
    };
  }

  it("reports the server path when a text read finds the connection gone, and passes the error on", async () => {
    const inner = previewGateway();
    const failure = { kind: "notConnected", message: "Not connected" };
    inner.readText.mockRejectedValueOnce(failure);
    const onNotConnected = vi.fn();
    const gateway = withConnectionLossReported(inner, onNotConnected);

    await expect(gateway.readText(`${SERVER_FOLDER}/a.txt`, 10)).rejects.toBe(failure);
    expect(onNotConnected).toHaveBeenCalledWith(`${SERVER_FOLDER}/a.txt`);
  });

  it("reports a lost connection for an image read too", async () => {
    const inner = previewGateway();
    inner.readImage.mockRejectedValueOnce({ kind: "notConnected", message: "Not connected" });
    const onNotConnected = vi.fn();

    await expect(withConnectionLossReported(inner, onNotConnected).readImage(`${SERVER_FOLDER}/a.png`)).rejects.toBeDefined();
    expect(onNotConnected).toHaveBeenCalledWith(`${SERVER_FOLDER}/a.png`);
  });

  it("does not report other failures", async () => {
    const inner = previewGateway();
    inner.readText.mockRejectedValueOnce({ kind: "tooLarge", message: "Too large" });
    const onNotConnected = vi.fn();

    await expect(withConnectionLossReported(inner, onNotConnected).readText(`${SERVER_FOLDER}/a.txt`, 10)).rejects.toBeDefined();
    expect(onNotConnected).not.toHaveBeenCalled();
  });
});
