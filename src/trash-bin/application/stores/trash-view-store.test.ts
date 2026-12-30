import { describe, expect, it } from "vitest";
import { createTrashViewStore } from "./trash-view-store";

describe("trash view store", () => {
  it("opens with an empty selection and clears it on close", () => {
    const store = createTrashViewStore();
    store.getState().open();
    store.getState().selectOnly("a");

    store.getState().close();

    expect(store.getState().isOpen).toBe(false);
    expect(store.getState().selectedIds).toEqual([]);
  });

  it("selects one item, toggles more with the modifier, and selects all", () => {
    const store = createTrashViewStore();

    store.getState().selectOnly("a");
    store.getState().toggleSelection("b");
    expect(store.getState().selectedIds).toEqual(["a", "b"]);

    store.getState().toggleSelection("a");
    expect(store.getState().selectedIds).toEqual(["b"]);

    store.getState().selectAll(["a", "b", "c"]);
    expect(store.getState().selectedIds).toEqual(["a", "b", "c"]);

    store.getState().clearSelection();
    expect(store.getState().selectedIds).toEqual([]);
  });
});
