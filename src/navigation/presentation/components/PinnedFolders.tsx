import { useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useDirectoryBrowsing } from "../../../directory-browsing";
import { ContextMenu, type ContextMenuItem } from "../../../shared/components/ContextMenu";
import { Icon } from "../../../shared/icons/Icon";
import { pinnedFolderLabel, type PinnedFolderStep } from "../../domain/services/pinned-folders";
import { useNavigation } from "../context/NavigationContext";
import placeStyles from "./Place.module.css";
import styles from "./PinnedFolders.module.css";

interface PinnedFoldersProps {
  folders: string[];
  onUnpinFolder: (path: string) => void;
  onMovePinnedFolder: (path: string, step: PinnedFolderStep) => void;
}

interface FolderMenu {
  path: string;
  trigger: HTMLButtonElement;
  x: number;
  y: number;
}

export function PinnedFolders({ folders, onUnpinFolder, onMovePinnedFolder }: PinnedFoldersProps) {
  const headingId = useId();
  const navigateTo = useNavigation((state) => state.navigateTo);
  const currentPath = useDirectoryBrowsing((state) => state.listing?.path ?? null);
  const [menu, setMenu] = useState<FolderMenu | null>(null);

  if (folders.length === 0) return null;

  function openMenuAtPointer(event: MouseEvent<HTMLButtonElement>, path: string) {
    event.preventDefault();
    setMenu({ path, trigger: event.currentTarget, x: event.clientX, y: event.clientY });
  }

  function openMenuFromKeyboard(event: KeyboardEvent<HTMLButtonElement>, path: string) {
    const isMenuKey = event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
    if (!isMenuKey) return;
    event.preventDefault();
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    setMenu({ path, trigger: event.currentTarget, x: left, y: bottom });
  }

  function closeMenu() {
    menu?.trigger.focus();
    setMenu(null);
  }

  function menuItemsFor(path: string): ContextMenuItem[] {
    const index = folders.indexOf(path);
    const moveItems: ContextMenuItem[] = [];
    if (index > 0) moveItems.push({ label: "Move up", onSelect: () => onMovePinnedFolder(path, -1) });
    if (index < folders.length - 1) {
      moveItems.push({ label: "Move down", onSelect: () => onMovePinnedFolder(path, 1) });
    }
    const unpinItem: ContextMenuItem = { label: "Unpin from sidebar", onSelect: () => onUnpinFolder(path) };
    return moveItems.length > 0 ? [...moveItems, "separator", unpinItem] : [unpinItem];
  }

  return (
    <div className={styles.group} role="group" aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        Pinned
      </h2>
      {folders.map((path) => (
        <button
          key={path}
          type="button"
          className={`${placeStyles.place} ${styles.folder}`}
          data-drop-path={path}
          title={path}
          aria-current={path === currentPath ? "page" : undefined}
          onClick={() => navigateTo(path)}
          onContextMenu={(event) => openMenuAtPointer(event, path)}
          onKeyDown={(event) => openMenuFromKeyboard(event, path)}
        >
          <Icon name="pin" />
          <span className={styles.label}>{pinnedFolderLabel(path)}</span>
        </button>
      ))}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItemsFor(menu.path)}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}
