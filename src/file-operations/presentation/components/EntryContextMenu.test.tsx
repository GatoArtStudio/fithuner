import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createFileOperationsStore } from "../../application/stores/file-operations-store";
import { FileOperationsProvider } from "../context/FileOperationsContext";
import { EntryContextMenu } from "./EntryContextMenu";

const SERVER_FILE = "remote://abc/var/www/index.html";

function renderMenu(readOnly: boolean, renderExtraItems?: Parameters<typeof EntryContextMenu>[0]["renderExtraItems"]) {
  const store = createFileOperationsStore({
    gateway: {
      openEntry: vi.fn(async () => undefined),
      createEntry: vi.fn(),
      renameEntry: vi.fn(),
      trashEntries: vi.fn(),
      deleteEntriesPermanently: vi.fn(),
      moveEntries: vi.fn(),
      restoreEntries: vi.fn(),
    },
    directory: {
      selectedPaths: () => [],
      currentDirectoryPath: () => "remote://abc/var/www",
      refresh: vi.fn(async () => undefined),
      selectEntry: vi.fn(),
    },
    notifyError: vi.fn(),
  });
  act(() => store.getState().openContextMenu({ target: { path: SERVER_FILE, kind: "file" }, x: 0, y: 0, readOnly }));
  render(
    <FileOperationsProvider store={store}>
      <EntryContextMenu renderExtraItems={renderExtraItems} />
    </FileOperationsProvider>,
  );
  return store;
}

describe("EntryContextMenu on a read-only folder", () => {
  it("does not offer Open for a file on a server, because opening is not available there", () => {
    renderMenu(true);

    expect(screen.queryByRole("menuitem", { name: /Open/ })).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps the extra items of a server file, without Open", () => {
    renderMenu(true, () => [{ label: "Pin to sidebar", onSelect: vi.fn() }]);

    expect(screen.getByRole("menuitem", { name: "Pin to sidebar" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Open/ })).toBeNull();
  });

  it("still offers Open for a local file", () => {
    const store = createFileOperationsStore({
      gateway: {
        openEntry: vi.fn(async () => undefined),
        createEntry: vi.fn(),
        renameEntry: vi.fn(),
        trashEntries: vi.fn(),
        deleteEntriesPermanently: vi.fn(),
        moveEntries: vi.fn(),
        restoreEntries: vi.fn(),
      },
      directory: {
      selectedPaths: () => [],
      currentDirectoryPath: () => "/home/ana",
      refresh: vi.fn(async () => undefined),
      selectEntry: vi.fn(),
    },
      notifyError: vi.fn(),
    });
    act(() => store.getState().openContextMenu({ target: { path: "/home/ana/a.txt", kind: "file" }, x: 0, y: 0 }));
    render(
      <FileOperationsProvider store={store}>
        <EntryContextMenu />
      </FileOperationsProvider>,
    );

    expect(screen.getByRole("menuitem", { name: /^Open/ })).toBeTruthy();
  });
});
