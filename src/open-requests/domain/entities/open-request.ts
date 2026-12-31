/** A folder to show with the entries to select in it, or a failure to tell the person about. */
export type OpenRequest =
  | { kind: "show"; folder: string; selection: string[] }
  | { kind: "failed"; message: string };
