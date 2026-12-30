import type { ReactNode } from "react";
import { useDirectoryBrowsing } from "../../../directory-browsing";
import type { PinnedFolderStep } from "../../domain/services/pinned-folders";
import { useNavigation } from "../context/NavigationContext";
import { usePlaces } from "../context/PlacesContext";
import { PinnedFolders } from "./PinnedFolders";
import { SidebarItem } from "./SidebarItem";
import styles from "./Sidebar.module.css";

export interface SidebarTrashEntry {
  isOpen: boolean;
  onOpen: () => void;
}

interface SidebarProps {
  footer?: ReactNode;
  pinnedFolders: string[];
  onUnpinFolder: (path: string) => void;
  onMovePinnedFolder: (path: string, step: PinnedFolderStep) => void;
  trash: SidebarTrashEntry;
}

export function Sidebar({ footer, pinnedFolders, onUnpinFolder, onMovePinnedFolder, trash }: SidebarProps) {
  const places = usePlaces((state) => state.places);
  const navigateTo = useNavigation((state) => state.navigateTo);
  const listedPath = useDirectoryBrowsing((state) => state.listing?.path ?? null);
  const currentPath = trash.isOpen ? null : listedPath;

  return (
    <nav className={styles.sidebar} aria-label="Places">
      {places.map((place) => (
        <SidebarItem
          key={`${place.kind}:${place.path}`}
          icon={place.kind}
          label={place.label}
          isCurrent={place.path === currentPath}
          data-drop-path={place.path}
          onClick={() => navigateTo(place.path)}
        />
      ))}
      <PinnedFolders
        folders={pinnedFolders}
        currentPath={currentPath}
        onUnpinFolder={onUnpinFolder}
        onMovePinnedFolder={onMovePinnedFolder}
      />
      <SidebarItem icon="trash" label="Trash" isCurrent={trash.isOpen} onClick={trash.onOpen} />
      {footer && <div className={styles.footer}>{footer}</div>}
    </nav>
  );
}
