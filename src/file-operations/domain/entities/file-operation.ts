export type NewEntryKind = "file" | "directory";

export type FileOperationErrorKind =
  | "alreadyExists"
  | "notFound"
  | "permissionDenied"
  | "notConnected"
  | "unsupported"
  | "invalidName"
  | "unexpected";

export interface FileOperationError {
  kind: FileOperationErrorKind;
  message: string;
}

export interface FailedEntry {
  path: string;
  error: FileOperationError;
}

export interface BatchOutcome {
  succeeded: string[];
  failed: FailedEntry[];
}

export interface EntryMove {
  from: string;
  to: string;
}

export type FileOperationEvent =
  | { type: "renamed"; from: string; to: string }
  | { type: "created"; path: string }
  | { type: "trashed"; paths: string[] }
  /** Permanent deletion. It is never undoable. */
  | { type: "deleted"; paths: string[] };

export interface EntryReference {
  path: string;
  kind: "file" | "directory";
}
