import type { TrashOutcome, TrashedEntry } from "../../domain/entities/trashed-entry";

export interface TrashGateway {
  isTrashViewAvailable(): Promise<boolean>;
  listTrash(): Promise<TrashedEntry[]>;
  restoreEntries(ids: string[]): Promise<TrashOutcome>;
  purgeEntries(ids: string[]): Promise<TrashOutcome>;
  openSystemTrash(): Promise<void>;
}
