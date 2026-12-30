import { ConfirmDialog } from "../../../shared/components/ConfirmDialog";
import { describePurgeConfirmation } from "../../domain/services/trash-messages";
import { useTrash } from "../context/TrashContext";

export function TrashConfirmationDialog() {
  const pendingPurge = useTrash((state) => state.pendingPurge);
  const entries = useTrash((state) => state.entries);
  const confirmPurge = useTrash((state) => state.confirmPurge);
  const cancelPurge = useTrash((state) => state.cancelPurge);

  if (pendingPurge === null) return null;

  const isEmptying = pendingPurge.isEmptying;
  return (
    <ConfirmDialog
      title={isEmptying ? "Empty trash?" : "Delete permanently?"}
      message={describePurgeConfirmation(pendingPurge.ids, entries)}
      confirmLabel={isEmptying ? "Empty trash" : "Delete"}
      isDanger
      onConfirm={() => void confirmPurge()}
      onCancel={cancelPurge}
    />
  );
}
