import type { TrashedEntry } from "../entities/trashed-entry";

/** Keeps only the selected ids that are still in the list, so a vanished item is never acted on. */
export function selectListedIds(selectedIds: string[], entries: TrashedEntry[]): string[] {
  const listedIds = new Set(entries.map((entry) => entry.id));
  return selectedIds.filter((id) => listedIds.has(id));
}
