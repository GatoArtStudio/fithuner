import { Icon } from "../../../shared/icons/Icon";
import styles from "./TrashView.module.css";

interface TrashToolbarProps {
  hasSelection: boolean;
  isEmpty: boolean;
  isBusy: boolean;
  onRestore: () => void;
  onDeletePermanently: () => void;
  onEmpty: () => void;
  onClose: () => void;
}

export function TrashToolbar({
  hasSelection,
  isEmpty,
  isBusy,
  onRestore,
  onDeletePermanently,
  onEmpty,
  onClose,
}: TrashToolbarProps) {
  const isSelectionActionDisabled = !hasSelection || isBusy;

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Trash actions">
      <button type="button" className={styles.button} disabled={isSelectionActionDisabled} onClick={onRestore}>
        Restore
      </button>
      <button
        type="button"
        className={`${styles.button} ${styles.danger}`}
        disabled={isSelectionActionDisabled}
        onClick={onDeletePermanently}
      >
        Delete permanently
      </button>
      <button type="button" className={styles.button} disabled={isEmpty || isBusy} onClick={onEmpty}>
        Empty trash
      </button>
      <button
        type="button"
        className={`icon-button ${styles.close}`}
        aria-label="Close trash"
        title="Close trash"
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
