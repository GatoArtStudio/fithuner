import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createTrashStore, type TrashStore } from "../../application/stores/trash-store";
import type { TrashedEntry } from "../../domain/entities/trashed-entry";
import { TrashProvider } from "../context/TrashContext";
import { TrashConfirmationDialog } from "./TrashConfirmationDialog";

function entry(id: string, name: string): TrashedEntry {
  return {
    id,
    name,
    originalPath: `/home/ana/${name}`,
    originalParentPath: "/home/ana",
    deletedAtMillis: null,
    kind: "file",
    sizeInBytes: 1,
  };
}

async function setup(entries: TrashedEntry[]) {
  const gateway = {
    isTrashViewAvailable: vi.fn(),
    listTrash: vi.fn().mockResolvedValue(entries),
    restoreEntries: vi.fn(),
    purgeEntries: vi.fn().mockResolvedValue({ succeeded: [], failed: [] }),
    openSystemTrash: vi.fn(),
  };
  const store: TrashStore = createTrashStore({ gateway, onRestored: vi.fn(), notify: vi.fn() });
  await store.getState().load();
  render(
    <TrashProvider store={store}>
      <TrashConfirmationDialog />
    </TrashProvider>,
  );
  return { store, gateway };
}

describe("TrashConfirmationDialog", () => {
  it("renders nothing until a purge is requested", async () => {
    await setup([entry("a", "a.txt")]);

    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks before deleting one item for good and names it", async () => {
    const { store, gateway } = await setup([entry("a", "a.txt")]);

    act(() => store.getState().requestPurge(["a"]));

    expect(screen.getByRole("heading", { name: "Delete permanently?" })).toBeTruthy();
    expect(screen.getByText('"a.txt" will be deleted for good. This cannot be undone.')).toBeTruthy();
    expect(gateway.purgeEntries).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(gateway.purgeEntries).toHaveBeenCalledWith(["a"]);
  });

  it("counts the items of a selection", async () => {
    const { store } = await setup([entry("a", "a.txt"), entry("b", "b.txt"), entry("c", "c.txt")]);

    act(() => store.getState().requestPurge(["a", "b", "c"]));

    expect(screen.getByText("3 items will be deleted for good. This cannot be undone.")).toBeTruthy();
  });

  it("asks before emptying the trash and confirms with Empty trash", async () => {
    const { store, gateway } = await setup([entry("a", "a.txt"), entry("b", "b.txt")]);

    act(() => store.getState().requestEmpty());

    expect(screen.getByRole("heading", { name: "Empty trash?" })).toBeTruthy();
    expect(screen.getByText("2 items will be deleted for good. This cannot be undone.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Empty trash" }));

    expect(gateway.purgeEntries).toHaveBeenCalledWith(["a", "b"]);
  });

  it("closes without deleting when cancelled or when Escape is pressed", async () => {
    const { store, gateway } = await setup([entry("a", "a.txt")]);
    act(() => store.getState().requestPurge(["a"]));

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();

    act(() => store.getState().requestPurge(["a"]));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(gateway.purgeEntries).not.toHaveBeenCalled();
  });
});
