import type { ClipboardFiles, ClipboardIntent } from "../entities/clipboard";

/**
 * Server files are never written to the system clipboard. They stay here, with the system content
 * that was there when they were copied. Files copied in another application afterwards change that content.
 */
export interface InternalClipboard {
  paths: string[];
  intent: ClipboardIntent;
  systemSnapshot: string;
}

export type ClipboardSource = "internal" | "system" | "none";

const NO_FILES_SNAPSHOT = "";

export function snapshotOf(files: ClipboardFiles): string {
  if (files.paths.length === 0) return NO_FILES_SNAPSHOT;
  return `${files.intent}\n${files.paths.join("\n")}`;
}

/**
 * The internal files win unless the system clipboard now holds files that were not there when they were copied.
 * Stale local files on the system clipboard are never pasted instead of the internal server files.
 */
export function chooseClipboardSource(internal: InternalClipboard | null, system: ClipboardFiles): ClipboardSource {
  const systemHasFiles = system.paths.length > 0;
  if (internal !== null) {
    const systemChanged = snapshotOf(system) !== internal.systemSnapshot;
    if (!(systemHasFiles && systemChanged)) return "internal";
  }
  return systemHasFiles ? "system" : "none";
}
