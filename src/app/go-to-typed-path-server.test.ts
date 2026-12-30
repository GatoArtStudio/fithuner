import { describe, expect, it, vi } from "vitest";
import type { DirectoryGateway, DirectoryListing, FileEntry } from "../directory-browsing";
import { createDirectoryBrowsingStore } from "../directory-browsing";
import { createNavigationStore } from "../navigation";
import { goToTypedPath, type GoToTypedPathDependencies } from "./go-to-typed-path";

const SERVER = "abc";
const WWW = "remote://abc/var/www";

function file(path: string): FileEntry {
  return { name: path.slice(path.lastIndexOf("/") + 1), path, kind: "file", isSymlink: false, isHidden: false, sizeInBytes: 0, modifiedAtMillis: null };
}

function setup(listings: Record<string, DirectoryListing | "notADirectory">) {
  const directoryGateway: DirectoryGateway = {
    listDirectory: vi.fn(async (path?: string) => {
      const answer = listings[path ?? ""];
      if (answer === "notADirectory") throw { kind: "notADirectory", message: "Not a directory" };
      if (answer === undefined) throw { kind: "notFound", message: "Path not found" };
      return answer;
    }),
  };
  const directoryBrowsingStore = createDirectoryBrowsingStore(directoryGateway);
  const navigationStore = createNavigationStore({
    openDirectory: (path) => directoryBrowsingStore.getState().openDirectory(path),
  });
  const deps: GoToTypedPathDependencies = {
    directoryGateway,
    navigationStore,
    directoryBrowsingStore,
    closeSearch: vi.fn(),
    homePath: "/home/ana",
    connectionId: SERVER,
    isCurrent: () => true,
  };
  return { deps, directoryGateway, directoryBrowsingStore };
}

describe("typing a path on a server", () => {
  it("goes to an absolute path on the same server", async () => {
    const { deps, directoryGateway, directoryBrowsingStore } = setup({
      [WWW]: { path: WWW, parentPath: "remote://abc/var", entries: [] },
    });

    const outcome = await goToTypedPath("/var/www", deps);

    expect(outcome).toEqual({ kind: "opened" });
    expect(directoryGateway.listDirectory).toHaveBeenCalledWith(WWW);
    expect(directoryBrowsingStore.getState().listing?.path).toBe(WWW);
  });

  it("treats a backslash as a normal character in a server path", async () => {
    const folder = "remote://abc/srv/a\\b";
    const { deps, directoryGateway } = setup({ [folder]: { path: folder, parentPath: "remote://abc/srv", entries: [] } });

    await goToTypedPath("/srv/a\\b", deps);

    expect(directoryGateway.listDirectory).toHaveBeenCalledWith(folder);
  });

  it.each(["~/www", "~", "www", "./www", "C:\\www"])("asks for a full path on the server for %j", async (text) => {
    const { deps, directoryGateway } = setup({});

    const outcome = await goToTypedPath(text, deps);

    expect(outcome).toEqual({ kind: "failed", message: "Type a full path on the server, such as /var/www" });
    expect(directoryGateway.listDirectory).not.toHaveBeenCalled();
  });

  it("does not use the home folder of this computer for a server", async () => {
    const { deps, directoryGateway } = setup({});

    await goToTypedPath("~/www", deps);

    expect(directoryGateway.listDirectory).not.toHaveBeenCalledWith("/home/ana/www");
  });

  it("opens the folder of a typed file with the file selected", async () => {
    const parent = "remote://abc/var/www";
    const notes = `${parent}/index.html`;
    const { deps, directoryBrowsingStore } = setup({
      [notes]: "notADirectory",
      [parent]: { path: parent, parentPath: "remote://abc/var", entries: [file(notes)] },
    });

    const outcome = await goToTypedPath("/var/www/index.html", deps);

    expect(outcome).toEqual({ kind: "opened" });
    expect(directoryBrowsingStore.getState().listing?.path).toBe(parent);
    expect(directoryBrowsingStore.getState().selectedPaths).toEqual([notes]);
  });

  it("keeps the local behaviour when the tab shows this computer", async () => {
    const { deps, directoryGateway } = setup({
      "/home/ana/www": { path: "/home/ana/www", parentPath: "/home/ana", entries: [] },
    });

    await goToTypedPath("~/www", { ...deps, connectionId: null });

    expect(directoryGateway.listDirectory).toHaveBeenCalledWith("/home/ana/www");
  });
});
