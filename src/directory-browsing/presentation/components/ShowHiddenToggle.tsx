import { Icon } from "../../../shared/icons/Icon";
import { useDirectoryBrowsing } from "../context/DirectoryBrowsingContext";

export function ShowHiddenToggle() {
  const showHidden = useDirectoryBrowsing((state) => state.showHidden);
  const toggleShowHidden = useDirectoryBrowsing((state) => state.toggleShowHidden);

  return (
    <button
      type="button"
      className="icon-button"
      aria-pressed={showHidden}
      title={showHidden ? "Hide hidden files (Ctrl+H)" : "Show hidden files (Ctrl+H)"}
      aria-keyshortcuts="Control+H"
      onClick={toggleShowHidden}
    >
      <Icon name={showHidden ? "eye" : "eyeOff"} />
    </button>
  );
}
