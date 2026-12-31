import { createStore, type StoreApi } from "zustand/vanilla";
import {
  clear,
  extendTo,
  invert,
  selectAll,
  selectOne,
  toggle,
  type SelectionState,
} from "../../../shared/selection";

export interface TrashViewState {
  isOpen: boolean;
  selectedIds: string[];
  /** Where a range selection starts. Null when there is none. */
  selectionAnchor: string | null;
  open: () => void;
  close: () => void;
  selectOnly: (id: string) => void;
  toggleSelection: (id: string) => void;
  extendSelectionTo: (id: string, orderedIds: string[], isAdditive: boolean) => void;
  selectAll: (ids: string[]) => void;
  invertSelection: (ids: string[]) => void;
  clearSelection: () => void;
}

export type TrashViewStore = StoreApi<TrashViewState>;

export function createTrashViewStore(): TrashViewStore {
  return createStore<TrashViewState>((set, get) => {
    function updateSelection(transform: (selection: SelectionState) => SelectionState) {
      const current: SelectionState = { selected: get().selectedIds, anchor: get().selectionAnchor };
      const next = transform(current);
      if (next !== current) set({ selectedIds: next.selected, selectionAnchor: next.anchor });
    }

    return {
      isOpen: false,
      selectedIds: [],
      selectionAnchor: null,
      open: () => set({ isOpen: true, selectedIds: [], selectionAnchor: null }),
      close: () => set({ isOpen: false, selectedIds: [], selectionAnchor: null }),
      selectOnly: (id) => updateSelection((selection) => selectOne(selection, id)),
      toggleSelection: (id) => updateSelection((selection) => toggle(selection, id)),
      extendSelectionTo: (id, orderedIds, isAdditive) =>
        updateSelection((selection) => extendTo(selection, orderedIds, id, isAdditive)),
      selectAll: (ids) => updateSelection((selection) => selectAll(selection, ids)),
      invertSelection: (ids) => updateSelection((selection) => invert(selection, ids)),
      clearSelection: () => updateSelection((selection) => clear(selection)),
    };
  });
}
