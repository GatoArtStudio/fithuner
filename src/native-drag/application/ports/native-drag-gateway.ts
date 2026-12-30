export type NativeDragMode = "copy" | "move";

export type NativeDragOutcome = "dropped" | "cancelled";

export type Unsubscribe = () => void;

export interface NativeDragGateway {
  start(paths: string[], mode: NativeDragMode): Promise<void>;
  subscribeToFinished(listener: (outcome: NativeDragOutcome) => void): Promise<Unsubscribe>;
}
