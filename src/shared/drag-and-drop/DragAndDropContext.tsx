import { createContext, useContext, type ReactNode } from "react";
import { useStore } from "zustand";
import type { DragSessionState, DragSessionStore } from "./drag-session-store";

export type DragMode = "copy" | "move";

/** The keys held while the pointer is released or moved. */
export interface DragModifiers {
  copyKey: boolean;
  moveKey: boolean;
}

export interface DropRequest {
  paths: string[];
  targetPath: string;
  mode: DragMode;
}

export interface LeaveWindowRequest {
  paths: string[];
  label: string;
  mode: DragMode;
}

export interface DragAndDropConfig {
  store: DragSessionStore;
  canDrop: (paths: string[], targetPath: string) => boolean;
  /** The action a drop of these paths on this folder performs, for the drag label and the drop. */
  modeFor: (paths: string[], targetPath: string, modifiers: DragModifiers) => DragMode;
  /** How a folder is named to the person, such as "Production/var/www". */
  describeLocation: (location: string) => string;
  onDrop: (request: DropRequest) => void;
  /** False when these paths must stay inside Fithuner: a drag past the window edge then starts nothing and cancels nothing. */
  canLeaveWindow?: (paths: string[]) => boolean;
  /**
   * Hands the drag to the system already at the window edge. Docks drawn over the window need it: the pointer never
   * leaves the window under them.
   */
  leavesAtWindowEdge?: boolean;
  /** Called once when a drag leaves the window, so the system can carry it to other applications. */
  onLeaveWindow?: (request: LeaveWindowRequest) => void;
  /** Opens a tab that a drag has been held over for a while. */
  onOpenTab?: (tabId: string) => void;
}

const DragAndDropContext = createContext<DragAndDropConfig | null>(null);

interface DragAndDropProviderProps extends DragAndDropConfig {
  children: ReactNode;
}

export function DragAndDropProvider({ children, ...config }: DragAndDropProviderProps) {
  return <DragAndDropContext.Provider value={config}>{children}</DragAndDropContext.Provider>;
}

export function useDragAndDropConfig(): DragAndDropConfig {
  const config = useContext(DragAndDropContext);
  if (!config) throw new Error("Drag and drop hooks must be used inside DragAndDropProvider");
  return config;
}

export function useDragSession<Selected>(selector: (state: DragSessionState) => Selected): Selected {
  return useStore(useDragAndDropConfig().store, selector);
}
