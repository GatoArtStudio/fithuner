import { describe, expect, it, vi } from "vitest";
import type { DirectoryError, DirectoryGateway, DirectoryListing, FileEntry } from "../directory-browsing";
import { createDirectoryBrowsingStore } from "../directory-browsing";
import { createNavigationStore } from "../navigation";
import { goToTypedPath, type GoToTypedPathDependencies } from "./go-to-typed-path";

function entry(path: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name: path.slice(path.lastIndexOf("/") + 1),
    path,
    kind,
    isSymlink: false,
    isHidden: false,
    sizeInBytes: 0,
    modifiedAtMillis: null,
  };
}

const LISTINGS: Record<string, DirectoryListing> = {
  "/home/user": { path: "/home/user", parentPath: "/home", entries: [entry("/home/user/Notes.txt")] },
  "/home": { path: "/home", parentPath: "/", entries: [entry("/home/user", "directory")] },
  "/home/user/Documents": { path: "/home/user/Documents", parentPath: "/home/user", entries: [] },
};

const ERRORS: Record<string, DirectoryError> = {
  "/missing": { kind: "notFound", message: "Path not found" },
  "/locked": { kind: "permissionDenied", message: "Permission denied" },
  "/home/user/Notes.txt": { kind: "notADirectory", message: "Not a directory" },
};

function setup(options: { homePath?: string | null; isCurrent?: () => boolean } = {}) {
  const directoryGateway: DirectoryGateway = {
    listDirectory: vi.fn(async (path?: string) => {
      const requested = path ?? "/home/user";
      const error = ERRORS[requested];
      if (error) throw error;
      const listing = LISTINGS[requested];
      if (!listing) throw { kind: "notFound", message: "Path not found" };
      return listing;
    }),
  };
  const directoryBrowsingStore = createDirectoryBrowsingStore(directoryGateway);
  const navigationStore = createNavigationStore({
    openDirectory: (path) => directoryBrowsingStore.getState().openDirectory(path),
  });
  const closeSearch = vi.fn();
  const deps: GoToTypedPathDependencies = {
    directoryGateway,
    navigationStore,
    directoryBrowsingStore,
    closeSearch,
    homePath: options.homePath === undefined ? "/home/user" : options.homePath,
    isCurrent: options.isCurrent ?? (() => true),
  };
  return { deps, directoryBrowsingStore, navigationStore, closeSearch, directoryGateway };
}

describe("goToTypedPath", () => {
  it("opens a folder, closes the search and reports it opened", async () => {
    const { deps, directoryBrowsingStore, navigationStore, closeSearch } = setup();

    const outcome = await goToTypedPath("/home", deps);

    expect(outcome).toEqual({ kind: "opened" });
    expect(directoryBrowsingStore.getState().listing?.path).toBe("/home");
    expect(navigationStore.getState().history.paths).toEqual(["/home"]);
    expect(closeSearch).toHaveBeenCalledOnce();
  });

  it("is stale when another navigation wins while the folder opens", async () => {
    const { deps, directoryBrowsingStore, navigationStore, closeSearch } = setup();
    await navigationStore.getState().navigateTo("/home/user");
    navigationStore.setState({
      navigateTo: async () => {
        await directoryBrowsingStore.getState().openDirectory("/home/user/Documents");
      },
    });

    expect(await goToTypedPath("/home", deps)).toEqual({ kind: "stale" });
    expect(closeSearch).not.toHaveBeenCalled();
  });

  it("dismisses empty text without touching the folder", async () => {
    const { deps, directoryGateway } = setup();

    expect(await goToTypedPath("   ", deps)).toEqual({ kind: "dismissed" });
    expect(directoryGateway.listDirectory).not.toHaveBeenCalled();
  });

  it("asks for a full path when the text is relative", async () => {
    const { deps, directoryGateway } = setup();

    expect(await goToTypedPath("Documents", deps)).toEqual({
      kind: "failed",
      message: "Type a full path, such as /home or ~/Documents",
    });
    expect(directoryGateway.listDirectory).not.toHaveBeenCalled();
  });

  it("asks for a Windows path when the home folder is a Windows path", async () => {
    const { deps } = setup({ homePath: "C:\\Users\\me" });

    expect(await goToTypedPath("Documents", deps)).toEqual({
      kind: "failed",
      message: "Type a full path, such as C:\\Users or ~\\Documents",
    });
  });

  it("keeps refusing a remote location typed in the path bar", async () => {
    const { deps, directoryGateway } = setup();

    expect(await goToTypedPath("remote://abc/var/www", deps)).toEqual({
      kind: "failed",
      message: "Type a full path, such as /home or ~/Documents",
    });
    expect(directoryGateway.listDirectory).not.toHaveBeenCalled();
  });

  it("expands ~ with the home folder", async () => {
    const { deps, directoryGateway } = setup();

    expect(await goToTypedPath("~/Documents", deps)).toEqual({ kind: "opened" });
    expect(directoryGateway.listDirectory).toHaveBeenCalledWith("/home/user/Documents");
  });

  it("removes quotes and decodes file URLs before checking", async () => {
    const { deps, directoryGateway } = setup();

    await goToTypedPath('"/home/user/Documents"', deps);
    await goToTypedPath("file:///home/user/Documents", deps);

    expect(directoryGateway.listDirectory).toHaveBeenNthCalledWith(1, "/home/user/Documents");
    expect(directoryGateway.listDirectory).toHaveBeenNthCalledWith(2, "/home/user/Documents");
  });

  it("explains that a folder does not exist and leaves the current folder alone", async () => {
    const { deps, directoryBrowsingStore, navigationStore } = setup();
    await navigationStore.getState().navigateTo("/home");

    const outcome = await goToTypedPath("/missing", deps);

    expect(outcome).toEqual({ kind: "failed", message: "This folder does not exist" });
    expect(directoryBrowsingStore.getState().listing?.path).toBe("/home");
    expect(directoryBrowsingStore.getState().error).toBeNull();
  });

  it("shows the message of other errors", async () => {
    const { deps } = setup();

    expect(await goToTypedPath("/locked", deps)).toEqual({ kind: "failed", message: "Permission denied" });
  });

  it("opens the parent folder with the file selected", async () => {
    const { deps, directoryBrowsingStore } = setup();

    expect(await goToTypedPath("/home/user/Notes.txt", deps)).toEqual({ kind: "opened" });
    expect(directoryBrowsingStore.getState().listing?.path).toBe("/home/user");
    expect(directoryBrowsingStore.getState().selectedPaths).toEqual(["/home/user/Notes.txt"]);
  });

  it("does not navigate when the edit was cancelled while it was checked", async () => {
    const { deps, directoryBrowsingStore } = setup({ isCurrent: () => false });

    expect(await goToTypedPath("/home", deps)).toEqual({ kind: "stale" });
    expect(directoryBrowsingStore.getState().listing).toBeNull();
  });

  it("reports the error when the folder cannot be opened after the check", async () => {
    const { deps, directoryGateway, directoryBrowsingStore } = setup();
    vi.mocked(directoryGateway.listDirectory)
      .mockResolvedValueOnce(LISTINGS["/home"])
      .mockRejectedValueOnce({ kind: "unexpected", message: "Disk gone" });

    expect(await goToTypedPath("/home", deps)).toEqual({ kind: "failed", message: "Disk gone" });
    expect(directoryBrowsingStore.getState().listing).toBeNull();
  });
});
