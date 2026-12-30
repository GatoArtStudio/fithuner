export type TrashedEntryKind = "file" | "directory";

export interface TrashedEntry {
  id: string;
  name: string;
  originalPath: string;
  originalParentPath: string;
  deletedAtMillis: number | null;
  kind: TrashedEntryKind;
  sizeInBytes: number | null;
}

export interface TrashError {
  kind: string;
  message: string;
}

export interface TrashFailure {
  id: string;
  name: string;
  error: TrashError;
}

export interface TrashOutcome {
  succeeded: string[];
  failed: TrashFailure[];
}
