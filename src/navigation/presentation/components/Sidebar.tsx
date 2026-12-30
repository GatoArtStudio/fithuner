import type { ReactNode } from "react";
import { useDirectoryBrowsing } from "../../../directory-browsing";
import { Icon } from "../../../shared/icons/Icon";
import type { PinnedFolderStep } from "../../domain/services/pinned-folders";
import { useNavigation } from "../context/NavigationContext";
import { usePlaces } from "../context/PlacesContext";
import { PinnedFolders } from "./PinnedFolders";
import placeStyles from "./Place.module.css";
import styles from "./Sidebar.module.css";

interface SidebarProps {
  footer?: ReactNode;
  pinnedFolders: string[];
  onUnpinFolder: (path: string) => void;
  onMovePinnedFolder: (path: string, step: PinnedFolderStep) => void;
}

export function Sidebar({ footer, pinnedFolders, onUnpinFolder, onMovePinnedFolder }: SidebarProps) {
  const places = usePlaces((state) => state.places);
  const navigateTo = useNavigation((state) => state.navigateTo);
  const currentPath = useDirectoryBrowsing((state) => state.listing?.path ?? null);

  return (
    <nav className={styles.sidebar} aria-label="Places">
      {places.map((place) => (
        <button
          key={`${place.kind}:${place.path}`}
          type="button"
          className={placeStyles.place}
          data-drop-path={place.path}
          aria-current={place.path === currentPath ? "page" : undefined}
          onClick={() => navigateTo(place.path)}
        >
          <Icon name={place.kind} />
          <span>{place.label}</span>
        </button>
      ))}
      <PinnedFolders
        folders={pinnedFolders}
        onUnpinFolder={onUnpinFolder}
        onMovePinnedFolder={onMovePinnedFolder}
      />
      {footer && <div className={styles.footer}>{footer}</div>}
    </nav>
  );
}
