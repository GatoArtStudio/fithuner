import { describe, expect, it, vi } from "vitest";
import { createDirectoryBrowsingStore } from "../directory-browsing";
import { bindRemoteConnections } from "./bind-remote-connections";
import { createWorkspaceStore } from "../workspace";
import type { BrowsingSession } from "./browsing-session";

describe("bindRemoteConnections", () => {
  it("reloads the saved connections when a tab becomes disconnected, once", async () => {
    const listDirectory = vi.fn(async (path?: string) => ({ path: path ?? "/home/ana", parentPath: null, entries: [] }));
    const directory = createDirectoryBrowsingStore({ listDirectory });
    await directory.getState().openDirectory("/home/ana");
    const session = { id: "s1", directoryBrowsingStore: directory } as unknown as BrowsingSession;
    const workspaceStore = createWorkspaceStore<BrowsingSession>({
      createSession: () => session,
      disposeSession: () => undefined,
      currentPathOf: () => undefined,
    });
    const load = vi.fn(async () => undefined);
    const stop = bindRemoteConnections({ workspaceStore, load });

    directory.getState().markDisconnected("remote://abc/var");
    directory.getState().markDisconnected("remote://abc/var");
    await Promise.resolve();

    expect(load).toHaveBeenCalledTimes(1);
    stop();
  });
});
