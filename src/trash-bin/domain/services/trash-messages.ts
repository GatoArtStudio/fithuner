import type { TrashFailure, TrashedEntry } from "../entities/trashed-entry";

export type TrashAction = "restore" | "delete";

export function countLabel(count: number): string {
  return count === 1 ? "1 item" : `${count} items`;
}

export function describeRestored(count: number): string {
  return `Restored ${countLabel(count)}`;
}

export function describeDeleted(count: number): string {
  return `Deleted ${countLabel(count)} for good`;
}

export function describeFailure(action: TrashAction, failure: TrashFailure, failedCount: number): string {
  const extraCount = failedCount - 1;
  const suffix = extraCount > 0 ? ` (and ${extraCount} more)` : "";
  return `Could not ${action} "${failure.name}": ${failure.error.message}${suffix}`;
}

export function describePurgeConfirmation(ids: string[], entries: TrashedEntry[]): string {
  const [onlyId] = ids;
  const onlyEntry = ids.length === 1 ? entries.find((entry) => entry.id === onlyId) : undefined;
  if (onlyEntry) return `"${onlyEntry.name}" will be deleted for good. This cannot be undone.`;
  return `${countLabel(ids.length)} will be deleted for good. This cannot be undone.`;
}
