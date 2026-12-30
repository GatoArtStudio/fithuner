import { invoke } from "@tauri-apps/api/core";
import type { TrashGateway } from "../../../application/ports/trash-gateway";
import type { TrashOutcome, TrashedEntry } from "../../../domain/entities/trashed-entry";

export const tauriTrashGateway: TrashGateway = {
  isTrashViewAvailable: () => invoke<boolean>("is_trash_view_available"),
  listTrash: () => invoke<TrashedEntry[]>("list_trash"),
  restoreEntries: (ids) => invoke<TrashOutcome>("restore_trashed_entries", { ids }),
  purgeEntries: (ids) => invoke<TrashOutcome>("purge_trashed_entries", { ids }),
  openSystemTrash: () => invoke<void>("open_system_trash"),
};
