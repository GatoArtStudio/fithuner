import { createContext, useContext, type ReactNode } from "react";
import { useStore } from "zustand";
import type { RemoteConnectionsState, RemoteConnectionsStore } from "../../application/stores/remote-connections-store";

const RemoteConnectionsContext = createContext<RemoteConnectionsStore | null>(null);

interface RemoteConnectionsProviderProps {
  store: RemoteConnectionsStore;
  children: ReactNode;
}

export function RemoteConnectionsProvider({ store, children }: RemoteConnectionsProviderProps) {
  return <RemoteConnectionsContext.Provider value={store}>{children}</RemoteConnectionsContext.Provider>;
}

export function useRemoteConnections<Selected>(selector: (state: RemoteConnectionsState) => Selected): Selected {
  const store = useContext(RemoteConnectionsContext);
  if (!store) throw new Error("useRemoteConnections must be used inside RemoteConnectionsProvider");
  return useStore(store, selector);
}
