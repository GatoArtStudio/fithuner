import { ConfirmDialog } from "../../../shared/components/ConfirmDialog";
import { nameOf } from "../../../shared/locations";
import { useFileOperations } from "../context/FileOperationsContext";

export function DeleteConfirmationDialog() {
  const pendingDeletion = useFileOperations((state) => state.pendingDeletion);
  const confirm = useFileOperations((state) => state.confirmDeletion);
  const cancel = useFileOperations((state) => state.cancelDeletion);

  if (!pendingDeletion) return null;

  const { paths, mode, serverName } = pendingDeletion;
  const subject = paths.length === 1 ? `"${nameOf(paths[0])}"` : `${paths.length} items`;

  return mode === "permanent" ? (
    <ConfirmDialog
      title={serverName === null ? "Delete permanently?" : `Delete permanently from ${serverName}?`}
      message={`${subject} will be deleted for good. This cannot be undone.`}
      confirmLabel="Delete"
      isDanger
      onConfirm={() => void confirm()}
      onCancel={cancel}
    />
  ) : (
    <ConfirmDialog
      title="Move to trash?"
      message={`${subject} will be moved to the trash.`}
      confirmLabel="Move to trash"
      onConfirm={() => void confirm()}
      onCancel={cancel}
    />
  );
}
