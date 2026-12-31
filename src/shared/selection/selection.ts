/** Selected ids in the order they were picked. The last one is the cursor. */
export interface SelectionState {
  selected: string[];
  /** Where a range starts. Null when there is none. */
  anchor: string | null;
}

export const EMPTY_SELECTION: SelectionState = { selected: [], anchor: null };

/** Every function returns the state it was given when nothing changes, so callers can compare identity. */
function finish(state: SelectionState, selected: string[], anchor: string | null): SelectionState {
  if (anchor === state.anchor && sameIds(state.selected, selected)) return state;
  return { selected, anchor };
}

function sameIds(first: string[], second: string[]): boolean {
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

function cursorOf(selected: string[]): string | null {
  return selected.length > 0 ? selected[selected.length - 1] : null;
}

export function selectOne(state: SelectionState, id: string): SelectionState {
  return finish(state, [id], id);
}

export function toggle(state: SelectionState, id: string): SelectionState {
  const selected = state.selected.includes(id)
    ? state.selected.filter((selectedId) => selectedId !== id)
    : [...state.selected, id];
  return finish(state, selected, id);
}

/**
 * True when the list should scroll to the cursor: a click or a key put it there. Selecting all, inverting and
 * deselecting one item leave the list where it is.
 */
export function shouldFollowCursor(state: SelectionState): boolean {
  return state.anchor !== null && state.selected.includes(state.anchor);
}

export function clear(state: SelectionState): SelectionState {
  return finish(state, [], null);
}

/** Drops the selected ids and the anchor that are not in the listed set. */
export function retainListed(state: SelectionState, listedIds: ReadonlySet<string>): SelectionState {
  const selected = state.selected.filter((id) => listedIds.has(id));
  const anchor = state.anchor !== null && listedIds.has(state.anchor) ? state.anchor : null;
  return finish(state, selected, anchor);
}

/**
 * Selects the range from the anchor to the target, both included, in the order the list shows them.
 * The range is stored from anchor to target, so the target is the cursor in either direction.
 * Without an anchor the range starts at the cursor, then at the target itself.
 */
export function extendTo(
  state: SelectionState,
  orderedIds: string[],
  target: string,
  isAdditive: boolean,
): SelectionState {
  const targetIndex = orderedIds.indexOf(target);
  if (targetIndex === -1) return state;

  const listedIds = new Set(orderedIds);
  const current = retainListed(state, listedIds);
  const anchor = current.anchor ?? cursorOf(current.selected) ?? target;
  const anchorIndex = orderedIds.indexOf(anchor);
  const range =
    targetIndex >= anchorIndex
      ? orderedIds.slice(anchorIndex, targetIndex + 1)
      : orderedIds.slice(targetIndex, anchorIndex + 1).reverse();

  if (!isAdditive) return finish(state, range, anchor);

  const rangeIds = new Set(range);
  const kept = current.selected.filter((id) => !rangeIds.has(id));
  return finish(state, [...kept, ...range], anchor);
}

/** Selects every listed id. The cursor stays the cursor when it is listed. No single item starts it, so there is no anchor. */
export function selectAll(state: SelectionState, orderedIds: string[]): SelectionState {
  const cursor = cursorOf(state.selected);
  const others = orderedIds.filter((id) => id !== cursor);
  const isCursorListed = cursor !== null && others.length < orderedIds.length;
  return finish(state, isCursorListed ? [...others, cursor] : others, null);
}

/** Selects the listed ids that are not selected now, and deselects the others. It leaves no anchor. */
export function invert(state: SelectionState, orderedIds: string[]): SelectionState {
  const selectedIds = new Set(state.selected);
  return finish(state, orderedIds.filter((id) => !selectedIds.has(id)), null);
}
