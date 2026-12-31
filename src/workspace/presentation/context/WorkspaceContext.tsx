import { createContext, useContext, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { createTabDragStore, type TabDragState, type TabDragStore } from "../../application/stores/tab-drag-store";
import type {
  WorkspaceSession,
  WorkspaceState,
  WorkspaceStore,
} from "../../application/stores/workspace-store";

const WorkspaceContext = createContext<WorkspaceStore<WorkspaceSession> | null>(null);
const TabDragContext = createContext<TabDragStore | null>(null);

interface WorkspaceProviderProps<Session extends WorkspaceSession> {
  store: WorkspaceStore<Session>;
  children: ReactNode;
}

export function WorkspaceProvider<Session extends WorkspaceSession>({
  store,
  children,
}: WorkspaceProviderProps<Session>) {
  const [dragStore] = useState(createTabDragStore);
  return (
    <WorkspaceContext.Provider value={store as unknown as WorkspaceStore<WorkspaceSession>}>
      <TabDragContext.Provider value={dragStore}>{children}</TabDragContext.Provider>
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace<Session extends WorkspaceSession, Selected>(
  selector: (state: WorkspaceState<Session>) => Selected,
): Selected {
  const store = useContext(WorkspaceContext);
  if (!store) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return useStore(store as unknown as WorkspaceStore<Session>, selector);
}

export function useWorkspaceStoreApi(): WorkspaceStore<WorkspaceSession> {
  const store = useContext(WorkspaceContext);
  if (!store) throw new Error("useWorkspaceStoreApi must be used inside WorkspaceProvider");
  return store;
}

export function useTabDragStoreApi(): TabDragStore {
  const store = useContext(TabDragContext);
  if (!store) throw new Error("useTabDragStoreApi must be used inside WorkspaceProvider");
  return store;
}

export function useTabDragState<Selected>(selector: (state: TabDragState) => Selected): Selected {
  return useStore(useTabDragStoreApi(), selector);
}
