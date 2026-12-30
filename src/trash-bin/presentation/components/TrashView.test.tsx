import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createTrashStore, type TrashStore } from "../../application/stores/trash-store";
import { createTrashViewStore, type TrashViewStore } from "../../application/stores/trash-view-store";
import type { TrashedEntry } from "../../domain/entities/trashed-entry";
import { TrashProvider } from "../context/TrashContext";
import { TrashViewProvider } from "../context/TrashViewContext";
import { TrashView } from "./TrashView";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 34,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, start: index * 34 })),
    scrollToIndex: vi.fn(),
  }),
}));

function entry(id: string, overrides: Partial<TrashedEntry> = {}): TrashedEntry {
  return {
    id,
    name: `${id}.txt`,
    originalPath: `/home/ana/${id}.txt`,
    originalParentPath: "/home/ana",
    deletedAtMillis: null,
    kind: "file",
    sizeInBytes: 2048,
    ...overrides,
  };
}

interface SetupOptions {
  entries?: TrashedEntry[];
  listTrash?: () => Promise<TrashedEntry[]>;
  selectedIds?: string[];
}

async function setup({ entries = [entry("a"), entry("b"), entry("c")], listTrash, selectedIds = [] }: SetupOptions = {}) {
  const gateway = {
    isTrashViewAvailable: vi.fn(),
    listTrash: vi.fn(listTrash ?? (async () => entries)),
    restoreEntries: vi.fn().mockResolvedValue({ succeeded: [], failed: [] }),
    purgeEntries: vi.fn().mockResolvedValue({ succeeded: [], failed: [] }),
    openSystemTrash: vi.fn(),
  };
  const trashStore: TrashStore = createTrashStore({ gateway, onRestored: vi.fn(), notify: vi.fn() });
  await trashStore.getState().load();
  const trashViewStore: TrashViewStore = createTrashViewStore();
  trashViewStore.getState().open();
  for (const id of selectedIds) trashViewStore.getState().toggleSelection(id);

  render(
    <TrashProvider store={trashStore}>
      <TrashViewProvider store={trashViewStore}>
        <TrashView />
      </TrashViewProvider>
    </TrashProvider>,
  );
  return { gateway, trashStore, trashViewStore };
}

function listbox() {
  return screen.getByRole("listbox", { name: "Trash contents" });
}

function row(name: string) {
  return screen.getByRole("option", { name: new RegExp(name) });
}

const selectedNames = () =>
  screen
    .queryAllByRole("option")
    .filter((option) => option.getAttribute("aria-selected") === "true")
    .map((option) => option.textContent ?? "");

describe("TrashView", () => {
  it("lists the original location, the deletion date and the size of files only", async () => {
    await setup({ entries: [entry("a"), entry("folder", { kind: "directory", sizeInBytes: null, originalParentPath: "/srv" })] });

    const folderRow = row("folder.txt");
    expect(within(folderRow).getByText("/srv")).toBeTruthy();
    expect(within(row("a.txt")).getByText("2 KB")).toBeTruthy();
    expect(within(folderRow).queryByText(/KB|MB|B$/)).toBeNull();
  });

  it("takes focus when it opens", async () => {
    await setup();

    expect(document.activeElement).toBe(listbox());
  });

  it("selects with a click and adds to the selection with Ctrl or Meta", async () => {
    await setup();

    fireEvent.click(row("a.txt"));
    fireEvent.click(row("c.txt"), { ctrlKey: true });
    expect(selectedNames()).toHaveLength(2);

    fireEvent.click(row("a.txt"), { metaKey: true });
    expect(selectedNames()).toHaveLength(1);
  });

  it("moves the selection with the arrows, Home and End", async () => {
    await setup();
    fireEvent.click(row("b.txt"));

    fireEvent.keyDown(listbox(), { key: "ArrowDown" });
    expect(selectedNames()[0]).toContain("c.txt");

    fireEvent.keyDown(listbox(), { key: "Home" });
    expect(selectedNames()[0]).toContain("a.txt");

    fireEvent.keyDown(listbox(), { key: "End" });
    expect(selectedNames()[0]).toContain("c.txt");
  });

  it("selects everything with Ctrl+A and clears the selection with Escape", async () => {
    await setup();

    fireEvent.keyDown(listbox(), { key: "a", ctrlKey: true });
    expect(selectedNames()).toHaveLength(3);

    fireEvent.keyDown(listbox(), { key: "Escape" });
    expect(selectedNames()).toHaveLength(0);
  });

  it("asks before purging the selection when Delete is pressed", async () => {
    const { gateway, trashStore } = await setup({ selectedIds: ["a"] });

    fireEvent.keyDown(listbox(), { key: "Delete" });

    expect(trashStore.getState().pendingPurge).toEqual({ ids: ["a"], isEmptying: false });
    expect(gateway.purgeEntries).not.toHaveBeenCalled();
  });

  it("does nothing on Enter", async () => {
    const { gateway, trashStore } = await setup({ selectedIds: ["a"] });

    fireEvent.keyDown(listbox(), { key: "Enter" });

    expect(trashStore.getState().pendingPurge).toBeNull();
    expect(gateway.restoreEntries).not.toHaveBeenCalled();
  });

  it("restores only the items that are still listed", async () => {
    const { gateway } = await setup({ selectedIds: ["a", "vanished"] });

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));

    expect(gateway.restoreEntries).toHaveBeenCalledWith(["a"]);
  });

  it("disables the selection actions without a selection and Empty trash when the trash is empty", async () => {
    await setup();

    expect(screen.getByRole("button", { name: "Restore" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Delete permanently" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Empty trash" }).hasAttribute("disabled")).toBe(false);
  });

  it("asks to empty the trash and captures the listed items", async () => {
    const { trashStore } = await setup();

    fireEvent.click(screen.getByRole("button", { name: "Empty trash" }));

    expect(trashStore.getState().pendingPurge).toEqual({ ids: ["a", "b", "c"], isEmptying: true });
  });

  it("opens a context menu on right click with Restore and a danger Delete permanently", async () => {
    const { trashStore } = await setup();

    fireEvent.contextMenu(row("b.txt"), { clientX: 10, clientY: 10 });
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Restore" })).toBeTruthy();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Delete permanently" }));

    expect(trashStore.getState().pendingPurge).toEqual({ ids: ["b"], isEmptying: false });
  });

  it("opens the context menu from the keyboard for the selection", async () => {
    await setup({ selectedIds: ["a"] });

    fireEvent.keyDown(listbox(), { key: "F10", shiftKey: true });

    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("shows the empty state", async () => {
    await setup({ entries: [] });

    expect(screen.getByText("The trash is empty")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("0 items");
  });

  it("shows the error and reloads the list on Try again", async () => {
    let shouldFail = true;
    const { gateway } = await setup({
      listTrash: async () => {
        if (shouldFail) throw { kind: "unavailable", message: "The trash is locked" };
        return [entry("a")];
      },
    });

    expect(screen.getByRole("alert").textContent).toContain("The trash is locked");
    shouldFail = false;
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });

    expect(gateway.listTrash).toHaveBeenCalledTimes(2);
    expect(row("a.txt")).toBeTruthy();
  });

  it("offers nothing to act on after a failed reload, and hides the count", async () => {
    const { gateway, trashStore } = await setup({ selectedIds: ["a"] });
    vi.mocked(gateway.listTrash).mockRejectedValueOnce({ kind: "unavailable", message: "The trash is locked" });
    await act(async () => {
      await trashStore.getState().load();
    });

    expect(screen.getByRole("alert").textContent).toContain("The trash is locked");
    expect(screen.getByRole("button", { name: "Empty trash" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Restore" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
    expect(trashStore.getState().pendingPurge).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("closes the trash and clears the selection from the close button", async () => {
    const { trashViewStore } = await setup({ selectedIds: ["a"] });

    fireEvent.click(screen.getByRole("button", { name: "Close trash" }));

    expect(trashViewStore.getState().isOpen).toBe(false);
    expect(trashViewStore.getState().selectedIds).toEqual([]);
  });
});
