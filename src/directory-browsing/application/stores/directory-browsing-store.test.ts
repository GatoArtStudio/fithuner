import { describe, expect, it, vi } from "vitest";
import type { DirectoryListing } from "../../domain/entities/file-entry";
import { createDirectoryBrowsingStore, selectTabLocation } from "./directory-browsing-store";
import type { DirectoryGateway } from "../ports/directory-gateway";

function listingAt(path: string): DirectoryListing {
  return { path, parentPath: null, entries: [] };
}

function gatewayReturning(listing: DirectoryListing): DirectoryGateway {
  return { listDirectory: vi.fn().mockResolvedValue(listing) };
}

describe("directory browsing store", () => {
  it("loads a directory and resets the selection", async () => {
    const store = createDirectoryBrowsingStore(gatewayReturning(listingAt("/home")));
    store.getState().selectOnly("/old");

    const openedPath = await store.getState().openDirectory("/home");

    expect(openedPath).toBe("/home");
    expect(store.getState().listing?.path).toBe("/home");
    expect(store.getState().selectedPaths).toEqual([]);
    expect(store.getState().isLoading).toBe(false);
  });

  it("keeps the previous listing and exposes the error when loading fails", async () => {
    const gateway: DirectoryGateway = {
      listDirectory: vi
        .fn()
        .mockResolvedValueOnce(listingAt("/home"))
        .mockRejectedValueOnce({ kind: "permissionDenied", message: "Permission denied" }),
    };
    const store = createDirectoryBrowsingStore(gateway);
    await store.getState().openDirectory("/home");

    const openedPath = await store.getState().openDirectory("/root");

    expect(openedPath).toBeNull();
    expect(store.getState().listing?.path).toBe("/home");
    expect(store.getState().error?.kind).toBe("permissionDenied");
  });

  it("ignores a stale response when a newer request was made", async () => {
    let resolveSlow: (listing: DirectoryListing) => void = () => {};
    const gateway: DirectoryGateway = {
      listDirectory: vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => (resolveSlow = resolve)))
        .mockResolvedValueOnce(listingAt("/fast")),
    };
    const store = createDirectoryBrowsingStore(gateway);

    const slowRequest = store.getState().openDirectory("/slow");
    await store.getState().openDirectory("/fast");
    resolveSlow(listingAt("/slow"));

    expect(await slowRequest).toBeNull();
    expect(store.getState().listing?.path).toBe("/fast");
  });

  it("toggles the sort direction on the same key and resets it on a new key", () => {
    const store = createDirectoryBrowsingStore(gatewayReturning(listingAt("/")));

    store.getState().toggleSort("name");
    expect(store.getState().sort).toEqual({ key: "name", direction: "descending" });

    store.getState().toggleSort("size");
    expect(store.getState().sort).toEqual({ key: "size", direction: "ascending" });
  });

  it("toggles individual selections", () => {
    const store = createDirectoryBrowsingStore(gatewayReturning(listingAt("/")));

    store.getState().selectOnly("/a");
    store.getState().toggleSelection("/b");
    store.getState().toggleSelection("/a");

    expect(store.getState().selectedPaths).toEqual(["/b"]);
  });

  it("sets the hidden files visibility explicitly", () => {
    const store = createDirectoryBrowsingStore(gatewayReturning(listingAt("/")));

    store.getState().setShowHidden(true);

    expect(store.getState().showHidden).toBe(true);
  });

  describe("reload", () => {
    const entry = (name: string) => ({
      name,
      path: `/home/${name}`,
      kind: "file" as const,
      isSymlink: false,
      isHidden: false,
      sizeInBytes: 1,
      modifiedAtMillis: null,
    });

    it("updates the entries without showing the loading state and keeps the selection that still exists", async () => {
      const listDirectory = vi
        .fn()
        .mockResolvedValueOnce({ path: "/home", parentPath: null, entries: [entry("a"), entry("b")] })
        .mockResolvedValueOnce({ path: "/home", parentPath: null, entries: [entry("b"), entry("c")] });
      const store = createDirectoryBrowsingStore({ listDirectory });
      await store.getState().openDirectory("/home");
      store.getState().selectOnly("/home/a");
      store.getState().toggleSelection("/home/b");
      const loadingStates: boolean[] = [];
      store.subscribe((state) => loadingStates.push(state.isLoading));

      await store.getState().reload();

      expect(store.getState().listing?.entries.map((item) => item.name)).toEqual(["b", "c"]);
      expect(store.getState().selectedPaths).toEqual(["/home/b"]);
      expect(loadingStates).not.toContain(true);
    });

    it("does nothing before a folder is open", async () => {
      const gateway = gatewayReturning(listingAt("/home"));
      const store = createDirectoryBrowsingStore(gateway);

      await store.getState().reload();

      expect(gateway.listDirectory).not.toHaveBeenCalled();
    });

    it("drops a result that arrives after the user navigated elsewhere", async () => {
      let resolveReload: (listing: DirectoryListing) => void = () => {};
      const listDirectory = vi
        .fn()
        .mockResolvedValueOnce(listingAt("/home"))
        .mockImplementationOnce(() => new Promise<DirectoryListing>((resolve) => (resolveReload = resolve)))
        .mockResolvedValueOnce(listingAt("/other"));
      const store = createDirectoryBrowsingStore({ listDirectory });
      await store.getState().openDirectory("/home");

      const pending = store.getState().reload();
      await store.getState().openDirectory("/other");
      resolveReload(listingAt("/home"));
      await pending;

      expect(store.getState().listing?.path).toBe("/other");
    });

    it("exposes the error when the folder can no longer be read", async () => {
      const listDirectory = vi
        .fn()
        .mockResolvedValueOnce(listingAt("/home"))
        .mockRejectedValueOnce({ kind: "notFound", message: "gone" });
      const store = createDirectoryBrowsingStore({ listDirectory });
      await store.getState().openDirectory("/home");

      await store.getState().reload();

      expect(store.getState().error).toEqual({ kind: "notFound", message: "gone" });
      expect(store.getState().listing?.path).toBe("/home");
    });
  });
});

describe("disconnected server folders", () => {
  it("keeps the folder as disconnected with no listing when the connection is not open", async () => {
    const gateway = {
      listDirectory: vi.fn(async () => Promise.reject({ kind: "notConnected", message: "Not connected" })),
    };
    const store = createDirectoryBrowsingStore(gateway);

    const opened = await store.getState().openDirectory("remote://abc/var/www");

    expect(opened).toBe("remote://abc/var/www");
    expect(store.getState()).toMatchObject({
      listing: null,
      error: null,
      isLoading: false,
      disconnectedPath: "remote://abc/var/www",
    });
  });

  it("clears the disconnected folder when another folder opens", async () => {
    const gateway = {
      listDirectory: vi
        .fn()
        .mockRejectedValueOnce({ kind: "notConnected", message: "Not connected" })
        .mockResolvedValueOnce({ path: "/home/ana", parentPath: "/home", entries: [] }),
    };
    const store = createDirectoryBrowsingStore(gateway);
    await store.getState().openDirectory("remote://abc/var/www");

    await store.getState().openDirectory("/home/ana");

    expect(store.getState().disconnectedPath).toBeNull();
    expect(store.getState().listing?.path).toBe("/home/ana");
  });

  it("shows another failure as an error and not as disconnected", async () => {
    const gateway = {
      listDirectory: vi.fn(async () => Promise.reject({ kind: "notFound", message: "Missing" })),
    };
    const store = createDirectoryBrowsingStore(gateway);

    await store.getState().openDirectory("/gone");

    expect(store.getState()).toMatchObject({ disconnectedPath: null, error: { kind: "notFound" } });
  });

  it("turns a folder that loses its connection on reload into a disconnected one", async () => {
    const gateway = {
      listDirectory: vi
        .fn()
        .mockResolvedValueOnce({ path: "remote://abc/var", parentPath: "remote://abc/", entries: [] })
        .mockRejectedValueOnce({ kind: "notConnected", message: "Not connected" }),
    };
    const store = createDirectoryBrowsingStore(gateway);
    await store.getState().openDirectory("remote://abc/var");

    await store.getState().reload();

    expect(store.getState()).toMatchObject({ listing: null, disconnectedPath: "remote://abc/var" });
  });

  it("ignores an answer for a folder the tab already left", async () => {
    let answerSlow!: (value: unknown) => void;
    const gateway = {
      listDirectory: vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => (answerSlow = resolve)))
        .mockResolvedValueOnce({ path: "/home/ana", parentPath: "/home", entries: [] }),
    };
    const store = createDirectoryBrowsingStore(gateway);

    const slow = store.getState().openDirectory("remote://abc/slow");
    await store.getState().openDirectory("/home/ana");
    answerSlow({ path: "remote://abc/slow", parentPath: null, entries: [] });
    await slow;

    expect(store.getState().listing?.path).toBe("/home/ana");
  });

  it("drops a slow answer when the tab is marked disconnected meanwhile", async () => {
    let answerSlow!: (value: DirectoryListing) => void;
    const gateway = {
      listDirectory: vi.fn(() => new Promise<DirectoryListing>((resolve) => (answerSlow = resolve))),
    };
    const store = createDirectoryBrowsingStore(gateway);

    const slow = store.getState().openDirectory("remote://abc/var");
    store.getState().markDisconnected("remote://abc/var");
    answerSlow({ path: "remote://abc/var", parentPath: null, entries: [] });
    await slow;

    expect(store.getState()).toMatchObject({ listing: null, disconnectedPath: "remote://abc/var", isLoading: false });
  });

  it("refreshes a disconnected folder by trying to open it again", async () => {
    const gateway = {
      listDirectory: vi.fn(async () => Promise.reject({ kind: "notConnected", message: "Not connected" })),
    };
    const store = createDirectoryBrowsingStore(gateway);
    store.getState().markDisconnected("remote://abc/var");

    await store.getState().refresh();

    expect(gateway.listDirectory).toHaveBeenCalledWith("remote://abc/var");
    expect(store.getState().disconnectedPath).toBe("remote://abc/var");
  });
});

describe("selectTabLocation", () => {
  it("is the listed folder, or the disconnected folder, or nothing", () => {
    expect(selectTabLocation({ listing: { path: "/a", parentPath: null, entries: [] }, disconnectedPath: null, failedPath: null })).toBe("/a");
    expect(selectTabLocation({ listing: null, disconnectedPath: "remote://abc/b", failedPath: null })).toBe("remote://abc/b");
    expect(selectTabLocation({ listing: null, disconnectedPath: null, failedPath: null })).toBeNull();
    expect(selectTabLocation({ listing: null, disconnectedPath: null, failedPath: "remote://abc/c" })).toBe("remote://abc/c");
  });
});

describe("a server folder that fails after connecting", () => {
  it("keeps its location so the tab does not lose it", async () => {
    const gateway = {
      listDirectory: vi.fn(async () => Promise.reject({ kind: "notFound", message: "Missing" })),
    };
    const store = createDirectoryBrowsingStore(gateway);

    await store.getState().openDirectory("remote://abc/var/gone");

    expect(store.getState().failedPath).toBe("remote://abc/var/gone");
    expect(selectTabLocation(store.getState())).toBe("remote://abc/var/gone");
  });

  it("forgets the failed folder when another folder opens", async () => {
    const gateway = {
      listDirectory: vi
        .fn()
        .mockRejectedValueOnce({ kind: "notFound", message: "Missing" })
        .mockResolvedValueOnce({ path: "/home/ana", parentPath: "/home", entries: [] }),
    };
    const store = createDirectoryBrowsingStore(gateway);
    await store.getState().openDirectory("remote://abc/var/gone");

    await store.getState().openDirectory("/home/ana");

    expect(store.getState().failedPath).toBeNull();
  });
});
