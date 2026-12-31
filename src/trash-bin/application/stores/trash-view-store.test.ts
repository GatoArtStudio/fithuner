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
    expect(store.getState().selectedIds).toEqual(["a", "c", "b"]);

    store.getState().clearSelection();
    expect(store.getState().selectedIds).toEqual([]);
  });

  it("extends a range from the anchor in both directions and keeps the anchor", () => {
    const store = createTrashViewStore();
    const ids = ["a", "b", "c", "d"];
    store.getState().selectOnly("c");

    store.getState().extendSelectionTo("a", ids, false);
    expect(store.getState().selectedIds).toEqual(["c", "b", "a"]);
    expect(store.getState().selectionAnchor).toBe("c");

    store.getState().extendSelectionTo("d", ids, true);
    expect(store.getState().selectedIds).toEqual(["b", "a", "c", "d"]);
  });

  it("inverts the selection among the given ids", () => {
    const store = createTrashViewStore();
    store.getState().selectOnly("b");

    store.getState().invertSelection(["a", "b", "c"]);

    expect(store.getState().selectedIds).toEqual(["a", "c"]);
  });

  it("resets the anchor when it opens and closes", () => {
    const store = createTrashViewStore();
    store.getState().open();
    store.getState().selectOnly("a");

    store.getState().close();
    expect(store.getState().selectionAnchor).toBeNull();

    store.getState().open();
    expect(store.getState()).toMatchObject({ selectedIds: [], selectionAnchor: null });
  });
});
