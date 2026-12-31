import { useId, useState } from "react";
import { useNavigation } from "../../context/NavigationContext";
import type { ConnectionNameOf } from "../../../domain/services/breadcrumbs";
import { Breadcrumbs } from "./Breadcrumbs";
import { PathInput } from "./PathInput";
import styles from "./PathBar.module.css";

/** What happened to a typed path. "stale" means the edit was cancelled or replaced while it was checked. */
export type PathSubmitOutcome =
  | { kind: "opened" }
  | { kind: "dismissed" }
  | { kind: "stale" }
  | { kind: "failed"; message: string };

interface PathError {
  editId: number;
  message: string;
}

interface PathBarProps {
  currentPath: string | null;
  /** The text the path field starts with. Defaults to the current path; a server shows its path on the server. */
  editPath?: string | null;
  connectionNameOf?: ConnectionNameOf;
  /** Shown instead of the breadcrumbs, for example "Trash". Editing still works and starts at the current path. */
  label?: string;
  onSubmit: (text: string, editId: number) => Promise<PathSubmitOutcome>;
  onFinished: () => void;
}

export function PathBar({
  currentPath,
  editPath,
  connectionNameOf,
  label,
  onSubmit,
  onFinished,
}: PathBarProps) {
  const isEditing = useNavigation((state) => state.isEditingPath);
  const editId = useNavigation((state) => state.pathEditId);
  const startEditingPath = useNavigation((state) => state.startEditingPath);
  const stopEditingPath = useNavigation((state) => state.stopEditingPath);
  const [error, setError] = useState<PathError | null>(null);
  const errorMessage = error?.editId === editId ? error.message : null;
  const errorId = useId();

  function cancelEditing() {
    setError(null);
    stopEditingPath();
  }

  async function submit(text: string) {
    const outcome = await onSubmit(text, editId);
    if (outcome.kind === "stale") return;
    if (outcome.kind === "failed") {
      setError({ editId, message: outcome.message });
      return;
    }
    cancelEditing();
    onFinished();
  }

  function handleEscape() {
    cancelEditing();
    onFinished();
  }

  return (
    <div className={styles.pathBar}>
      {isEditing ? (
        <PathInput
          initialPath={(editPath === undefined ? currentPath : editPath) ?? ""}
          selectionId={editId}
          errorMessage={errorMessage}
          errorId={errorId}
          onSubmit={submit}
          onEdit={() => setError(null)}
          onEscape={handleEscape}
          onBlur={cancelEditing}
        />
      ) : (
        <Breadcrumbs
          currentPath={currentPath}
          label={label}
          connectionNameOf={connectionNameOf}
          onStartEditing={startEditingPath}
        />
      )}
      {isEditing && errorMessage !== null && (
        <p id={errorId} role="alert" className={styles.error}>
          {errorMessage}
        </p>
      )}
    </div>
  );
}
