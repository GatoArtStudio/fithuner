import { createContext, useContext, type ReactNode } from "react";
import { useStore } from "zustand";
import type { TrashViewState, TrashViewStore } from "../../application/stores/trash-view-store";

const TrashViewContext = createContext<TrashViewStore | null>(null);

interface TrashViewProviderProps {
  store: TrashViewStore;
  children: ReactNode;
}

export function TrashViewProvider({ store, children }: TrashViewProviderProps) {
  return <TrashViewContext.Provider value={store}>{children}</TrashViewContext.Provider>;
}

export function useTrashView<Selected>(selector: (state: TrashViewState) => Selected): Selected {
  const store = useContext(TrashViewContext);
  if (!store) throw new Error("useTrashView must be used inside TrashViewProvider");
  return useStore(store, selector);
}
