import { createStore, type StoreApi } from "zustand/vanilla";

export interface TrashViewState {
  isOpen: boolean;
  selectedIds: string[];
  open: () => void;
  close: () => void;
  selectOnly: (id: string) => void;
  toggleSelection: (id: string) => void;
  selectAll: (ids: string[]) => void;
  clearSelection: () => void;
}

export type TrashViewStore = StoreApi<TrashViewState>;

export function createTrashViewStore(): TrashViewStore {
  return createStore<TrashViewState>((set) => ({
    isOpen: false,
    selectedIds: [],
    open: () => set({ isOpen: true, selectedIds: [] }),
    close: () => set({ isOpen: false, selectedIds: [] }),
    selectOnly: (id) => set({ selectedIds: [id] }),
    toggleSelection: (id) =>
      set(({ selectedIds }) => ({
        selectedIds: selectedIds.includes(id)
          ? selectedIds.filter((selectedId) => selectedId !== id)
          : [...selectedIds, id],
      })),
    selectAll: (ids) => set({ selectedIds: [...ids] }),
    clearSelection: () => set({ selectedIds: [] }),
  }));
}
