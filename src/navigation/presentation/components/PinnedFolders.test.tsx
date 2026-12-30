import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createDirectoryBrowsingStore, DirectoryBrowsingProvider } from "../../../directory-browsing";
import { createNavigationStore } from "../../application/stores/navigation-store";
import { NavigationProvider } from "../context/NavigationContext";
import { PinnedFolders } from "./PinnedFolders";

async function renderPinnedFolders(folders: string[], currentPath = "/home/ana") {
  const listDirectory = vi.fn(async (path?: string) => ({ path: path ?? currentPath, parentPath: null, entries: [] }));
  const directoryBrowsingStore = createDirectoryBrowsingStore({ listDirectory });
  const navigationStore = createNavigationStore({ openDirectory: directoryBrowsingStore.getState().openDirectory });
  await navigationStore.getState().navigateTo(currentPath);
  const onUnpinFolder = vi.fn();
  const onMovePinnedFolder = vi.fn();

  const view = render(
    <DirectoryBrowsingProvider store={directoryBrowsingStore}>
      <NavigationProvider store={navigationStore}>
        <PinnedFolders
          folders={folders}
          currentPath={directoryBrowsingStore.getState().listing?.path ?? null}
          onUnpinFolder={onUnpinFolder}
          onMovePinnedFolder={onMovePinnedFolder}
        />
      </NavigationProvider>
    </DirectoryBrowsingProvider>,
  );
  return { ...view, listDirectory, onUnpinFolder, onMovePinnedFolder };
}

function folderButton(name: string) {
  return screen.getByRole("button", { name });
}

describe("PinnedFolders", () => {
  it("renders nothing when no folder is pinned", async () => {
    const { container } = await renderPinnedFolders([]);

    expect(container.innerHTML).toBe("");
  });

  it("lists the pinned folders in order under the Pinned heading", async () => {
    await renderPinnedFolders(["/home/ana/Projects", "/", "/srv/backups"]);

    const group = screen.getByRole("group", { name: "Pinned" });
    const names = within(group)
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(names).toEqual(["Projects", "/", "backups"]);
  });

  it("shows the full path as the tooltip and marks the current folder", async () => {
    await renderPinnedFolders(["/home/ana/Projects", "/home/ana/Music"], "/home/ana/Music");

    expect(folderButton("Projects").getAttribute("title")).toBe("/home/ana/Projects");
    expect(folderButton("Projects").getAttribute("aria-current")).toBeNull();
    expect(folderButton("Music").getAttribute("aria-current")).toBe("page");
  });

  it("navigates to a pinned folder when it is clicked", async () => {
    const { listDirectory } = await renderPinnedFolders(["/home/ana/Projects"]);

    fireEvent.click(folderButton("Projects"));

    expect(listDirectory).toHaveBeenLastCalledWith("/home/ana/Projects");
  });

  it("opens the menu on right click and does not show the browser menu", async () => {
    await renderPinnedFolders(["/home/ana/Projects", "/home/ana/Music"]);

    const notPrevented = fireEvent.contextMenu(folderButton("Music"), { clientX: 10, clientY: 20 });

    expect(notPrevented).toBe(false);
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Move up",
      "Unpin from sidebar",
    ]);
  });

  it("moves a folder up and down through the menu", async () => {
    const { onMovePinnedFolder } = await renderPinnedFolders(["/home/ana/Projects", "/home/ana/Music", "/srv"]);

    fireEvent.contextMenu(folderButton("Music"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up" }));
    fireEvent.contextMenu(folderButton("Music"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move down" }));

    expect(onMovePinnedFolder).toHaveBeenNthCalledWith(1, "/home/ana/Music", -1);
    expect(onMovePinnedFolder).toHaveBeenNthCalledWith(2, "/home/ana/Music", 1);
  });

  it("offers only the moves that are possible at the ends of the list", async () => {
    await renderPinnedFolders(["/home/ana/Projects", "/home/ana/Music"]);

    fireEvent.contextMenu(folderButton("Projects"));
    expect(screen.queryByRole("menuitem", { name: "Move up" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Move down" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.contextMenu(folderButton("Music"));
    expect(screen.getByRole("menuitem", { name: "Move up" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Move down" })).toBeNull();
  });

  it("unpins the folder from the menu", async () => {
    const { onUnpinFolder } = await renderPinnedFolders(["/home/ana/Projects"]);

    fireEvent.contextMenu(folderButton("Projects"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpin from sidebar" }));

    expect(onUnpinFolder).toHaveBeenCalledWith("/home/ana/Projects");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens the menu from the keyboard with the context menu key and with Shift+F10", async () => {
    await renderPinnedFolders(["/home/ana/Projects"]);

    fireEvent.keyDown(folderButton("Projects"), { key: "ContextMenu" });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.keyDown(folderButton("Projects"), { key: "F10", shiftKey: true });
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("gives the focus back to the folder when the menu closes", async () => {
    await renderPinnedFolders(["/home/ana/Projects"]);

    fireEvent.keyDown(folderButton("Projects"), { key: "ContextMenu" });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    expect(document.activeElement).toBe(folderButton("Projects"));
  });

  it("ignores F10 without Shift", async () => {
    await renderPinnedFolders(["/home/ana/Projects"]);

    fireEvent.keyDown(folderButton("Projects"), { key: "F10" });

    expect(screen.queryByRole("menu")).toBeNull();
  });
});
