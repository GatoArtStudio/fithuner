export type NativeDragMode = "copy" | "move";

export type NativeDragOutcome = "dropped" | "cancelled";

export type Unsubscribe = () => void;

/** The keys held during a system drag, which the page cannot see by itself. */
export interface NativeDragKeys {
  copyKey: boolean;
  moveKey: boolean;
}

export interface NativeDragGateway {
  start(paths: string[], mode: NativeDragMode): Promise<void>;
  subscribeToFinished(listener: (outcome: NativeDragOutcome) => void): Promise<Unsubscribe>;
  /** Called when the drag starts and when the keys change. Linux only. */
  subscribeToKeys(listener: (keys: NativeDragKeys) => void): Promise<Unsubscribe>;
}
