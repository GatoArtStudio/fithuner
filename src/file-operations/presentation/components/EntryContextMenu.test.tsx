import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createFileOperationsStore } from "../../application/stores/file-operations-store";
import { FileOperationsProvider } from "../context/FileOperationsContext";
import { EntryContextMenu } from "./EntryContextMenu";

const SERVER_FILE = "remote://abc/var/www/index.html";
const LOCAL_FILE = "/home/ana/a.txt";

function renderMenu(
  path: string,
  renderExtraItems?: Parameters<typeof EntryContextMenu>[0]["renderExtraItems"],
  openServerFile = vi.fn(async () => undefined),
) {
  const store = createFileOperationsStore({
    gateway: {
      openEntry: vi.fn(async () => undefined),
      createEntry: vi.fn(),
      renameEntry: vi.fn(),
      trashEntries: vi.fn(),
      deleteEntriesPermanently: vi.fn(),
      moveEntries: vi.fn(),
      restoreEntries: vi.fn(),
      prepareOpeningFolder: vi.fn(),
      openDownloadedCopy: vi.fn(),
    },
    directory: {
      selectedPaths: () => [path],
      cursorPath: () => path,
      currentDirectoryPath: () => "remote://abc/var/www",
      refresh: vi.fn(async () => undefined),
      selectEntry: vi.fn(),
    },
    notifyError: vi.fn(),
    openServerFile,
  });
  act(() => store.getState().openContextMenu({ target: { path, kind: "file" }, origin: "folder", x: 0, y: 0 }));
  render(
    <FileOperationsProvider store={store}>
      <EntryContextMenu renderExtraItems={renderExtraItems} />
    </FileOperationsProvider>,
  );
  return store;
}

describe("EntryContextMenu on a server file", () => {
  it("offers Delete permanently and no Move to trash", () => {
    renderMenu(SERVER_FILE);

    expect(screen.getByRole("menuitem", { name: /^Delete permanently/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Move to trash/ })).toBeNull();
  });

  it("offers Open, which downloads a copy and opens it", () => {
    renderMenu(SERVER_FILE);

    expect(screen.getByRole("menuitem", { name: /^Open/ })).toBeTruthy();
  });

  it("opens the server file through the store, which downloads a copy", () => {
    const openServerFile = vi.fn(async () => undefined);
    renderMenu(SERVER_FILE, undefined, openServerFile);

    act(() => screen.getByRole("menuitem", { name: /^Open/ }).click());

    expect(openServerFile).toHaveBeenCalledWith(SERVER_FILE);
  });

  it("still offers Rename, so server files can be renamed", () => {
    renderMenu(SERVER_FILE);

    expect(screen.getByRole("menuitem", { name: /^Rename/ })).toBeTruthy();
  });

  it("keeps the extra items, such as Cut and Copy", () => {
    renderMenu(SERVER_FILE, () => [{ label: "Copy", onSelect: vi.fn() }]);

    expect(screen.getByRole("menuitem", { name: "Copy" })).toBeTruthy();
  });

  it("asks for a permanent delete when Delete permanently is chosen", () => {
    const store = renderMenu(SERVER_FILE);

    act(() => screen.getByRole("menuitem", { name: /^Delete permanently/ }).click());

    expect(store.getState().pendingDeletion).toMatchObject({ mode: "permanent", serverName: "server" });
  });
});

describe("EntryContextMenu on a search result", () => {
  function renderSearchMenu(path: string, kind: "file" | "directory") {
    const store = renderMenu(path);
    act(() => store.getState().openContextMenu({ target: { path, kind }, origin: "search", x: 0, y: 0 }));
    return store;
  }

  it("offers Rename, Move to trash and Delete permanently, and no creation items", () => {
    renderSearchMenu(LOCAL_FILE, "file");

    expect(screen.getByRole("menuitem", { name: /^Rename/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Move to trash/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /^Delete permanently/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /New folder/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /New file/ })).toBeNull();
  });

  it("does not add its own Open item, which the app provides for results", () => {
    renderSearchMenu(LOCAL_FILE, "file");

    expect(screen.queryByRole("menuitem", { name: /^Open/ })).toBeNull();
  });
});

describe("EntryContextMenu on a local file", () => {
  it("offers Open, Move to trash and Delete permanently", () => {
    renderMenu(LOCAL_FILE);

    expect(screen.getByRole("menuitem", { name: /^Open/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Move to trash/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /^Delete permanently/ })).toBeTruthy();
  });
});
