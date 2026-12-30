import { createContext, useContext, type ReactNode } from "react";
import { useStore } from "zustand";
import type { TrashState, TrashStore } from "../../application/stores/trash-store";

const TrashContext = createContext<TrashStore | null>(null);

interface TrashProviderProps {
  store: TrashStore;
  children: ReactNode;
}

export function TrashProvider({ store, children }: TrashProviderProps) {
  return <TrashContext.Provider value={store}>{children}</TrashContext.Provider>;
}

export function useTrash<Selected>(selector: (state: TrashState) => Selected): Selected {
  const store = useContext(TrashContext);
  if (!store) throw new Error("useTrash must be used inside TrashProvider");
  return useStore(store, selector);
}
