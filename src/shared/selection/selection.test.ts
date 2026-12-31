import { describe, expect, it } from "vitest";
import { EMPTY_SELECTION, clear, extendTo, invert, retainListed, selectAll, selectOne, shouldFollowCursor, toggle, type SelectionState } from "./selection";

const LIST = ["a", "b", "c", "d", "e", "f"];

function stateOf(selected: string[], anchor: string | null): SelectionState {
  return { selected, anchor };
}

describe("selectOne and toggle", () => {
  it("selects one item and makes it the anchor", () => {
    expect(selectOne(EMPTY_SELECTION, "b")).toEqual({ selected: ["b"], anchor: "b" });
  });

  it("returns the same state when the single selection does not change", () => {
    const state = stateOf(["b"], "b");
    expect(selectOne(state, "b")).toBe(state);
  });

  it("adds an item with toggle and makes it the anchor and cursor", () => {
    expect(toggle(stateOf(["a"], "a"), "c")).toEqual({ selected: ["a", "c"], anchor: "c" });
  });

  it("removes an item with toggle and moves the anchor to it", () => {
    expect(toggle(stateOf(["a", "c", "d"], "a"), "c")).toEqual({ selected: ["a", "d"], anchor: "c" });
  });

  it("clears the selection and the anchor", () => {
    expect(clear(stateOf(["a"], "a"))).toEqual(EMPTY_SELECTION);
  });

  it("returns the same state when clearing an empty selection", () => {
    expect(clear(EMPTY_SELECTION)).toBe(EMPTY_SELECTION);
  });
});

describe("extendTo", () => {
  it("selects downward from the anchor, with the target as cursor", () => {
    const state = extendTo(stateOf(["b"], "b"), LIST, "e", false);

    expect(state).toEqual({ selected: ["b", "c", "d", "e"], anchor: "b" });
  });

  it("selects upward from the anchor, storing the range from anchor to target", () => {
    const state = extendTo(stateOf(["e"], "e"), LIST, "b", false);

    expect(state).toEqual({ selected: ["e", "d", "c", "b"], anchor: "e" });
    expect(state.selected[state.selected.length - 1]).toBe("b");
  });

  it("shrinks back past the anchor when the target moves over it", () => {
    const grown = extendTo(stateOf(["c"], "c"), LIST, "f", false);
    const shrunk = extendTo(grown, LIST, "a", false);

    expect(shrunk).toEqual({ selected: ["c", "b", "a"], anchor: "c" });
  });

  it("keeps the anchor when the range grows and shrinks", () => {
    const first = extendTo(stateOf(["b"], "b"), LIST, "d", false);
    const second = extendTo(first, LIST, "b", false);

    expect(second.anchor).toBe("b");
    expect(second.selected).toEqual(["b"]);
  });

  it("adds a range to the existing selection when additive, without duplicates", () => {
    const state = extendTo(stateOf(["a", "d"], "d"), LIST, "e", true);

    expect(state).toEqual({ selected: ["a", "d", "e"], anchor: "d" });
  });

  it("moves an additive range that overlaps the selection to the end, so the target stays the cursor", () => {
    const state = extendTo(stateOf(["c", "a"], "a"), LIST, "c", true);

    expect(state.selected[state.selected.length - 1]).toBe("c");
    expect(new Set(state.selected).size).toBe(state.selected.length);
  });

  it("starts from the cursor when the anchor is not in the list", () => {
    const state = extendTo(stateOf(["b", "d"], "gone"), LIST, "f", false);

    expect(state).toEqual({ selected: ["d", "e", "f"], anchor: "d" });
  });

  it("starts from the target when there is no anchor and no selection", () => {
    const state = extendTo(EMPTY_SELECTION, LIST, "c", false);

    expect(state).toEqual({ selected: ["c"], anchor: "c" });
  });

  it("ignores a target that is not in the list", () => {
    const state = stateOf(["a"], "a");

    expect(extendTo(state, LIST, "missing", false)).toBe(state);
  });

  it("does nothing on an empty list", () => {
    const state = EMPTY_SELECTION;

    expect(extendTo(state, [], "a", false)).toBe(state);
  });

  it("drops selected ids that are no longer listed", () => {
    const state = extendTo(stateOf(["gone", "a"], "a"), LIST, "b", false);

    expect(state.selected).toEqual(["a", "b"]);
  });

  it("returns the same state when the range is already the selection", () => {
    const state = stateOf(["b", "c", "d"], "b");

    expect(extendTo(state, LIST, "d", false)).toBe(state);
  });
});

describe("selectAll", () => {
  it("selects every listed id in list order", () => {
    expect(selectAll(EMPTY_SELECTION, LIST).selected).toEqual(LIST);
  });

  it("keeps the cursor last when it is still listed, so the list does not jump", () => {
    const state = selectAll(stateOf(["c"], "c"), LIST);

    expect(state.selected).toEqual(["a", "b", "d", "e", "f", "c"]);
    expect(state.selected[state.selected.length - 1]).toBe("c");
  });

  it("makes the last listed id the cursor when the old cursor is not listed", () => {
    const state = selectAll(stateOf(["gone"], null), LIST);

    expect(state.selected[state.selected.length - 1]).toBe("f");
  });

  it("leaves no anchor", () => {
    expect(selectAll(stateOf(["a"], "a"), LIST).anchor).toBeNull();
  });

  it("selects nothing on an empty list", () => {
    expect(selectAll(stateOf(["a"], "a"), [])).toEqual({ selected: [], anchor: null });
  });
});

describe("invert", () => {
  it("selects the unselected listed ids and deselects the others", () => {
    const state = invert(stateOf(["b", "d"], "d"), LIST);

    expect(state.selected).toEqual(["a", "c", "e", "f"]);
  });

  it("drops selected ids that are not listed", () => {
    const state = invert(stateOf(["gone"], null), ["a", "b"]);

    expect(state.selected).toEqual(["a", "b"]);
  });

  it("selects everything when nothing was selected", () => {
    expect(invert(EMPTY_SELECTION, LIST).selected).toEqual(LIST);
  });

  it("returns the same state when everything was selected and inverted to nothing", () => {
    const state = stateOf(LIST, null);

    expect(invert(state, LIST).selected).toEqual([]);
    expect(invert(stateOf([], null), []).selected).toEqual([]);
  });

  it("drops an anchor that is not listed", () => {
    expect(invert(stateOf([], "gone"), LIST).anchor).toBeNull();
  });
});

describe("retainListed", () => {
  it("keeps the selection and anchor when everything is listed", () => {
    const state = stateOf(["a", "b"], "a");

    expect(retainListed(state, new Set(LIST))).toBe(state);
  });

  it("removes unlisted ids and clears the anchor when it is unlisted", () => {
    const state = retainListed(stateOf(["a", "b", "c"], "b"), new Set(["a", "c"]));

    expect(state).toEqual({ selected: ["a", "c"], anchor: null });
  });
});

describe("shouldFollowCursor", () => {
  it("follows a click and a range", () => {
    const clicked = selectOne(EMPTY_SELECTION, "b");

    expect(shouldFollowCursor(clicked)).toBe(true);
    expect(shouldFollowCursor(extendTo(clicked, LIST, "e", false))).toBe(true);
  });

  it("stays in place after selecting all, inverting or deselecting one item", () => {
    const clicked = selectOne(EMPTY_SELECTION, "b");

    expect(shouldFollowCursor(selectAll(clicked, LIST))).toBe(false);
    expect(shouldFollowCursor(invert(clicked, LIST))).toBe(false);
    expect(shouldFollowCursor(toggle(toggle(clicked, "c"), "c"))).toBe(false);
  });
});
