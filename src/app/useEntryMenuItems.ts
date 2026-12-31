import type { ContextMenuItem } from "../shared/components/ContextMenu";
import type { ContextMenuOrigin, EntryReference } from "../file-operations";
import { useClipboardMenuItems } from "../file-clipboard";
import { selectTabLocation, useDirectoryBrowsing } from "../directory-browsing";
import type { SearchResultActions } from "./useSearchResultActions";
import { usePinnedFolders } from "./usePinnedFolders";

/** Joins the non-empty sections with a separator between them. */
function joinSections(sections: ContextMenuItem[][]): ContextMenuItem[] {
  return sections
    .filter((section) => section.length > 0)
    .flatMap((section, index) => (index === 0 ? section : ["separator" as const, ...section]));
}

export function useEntryMenuItems(
  searchActions: SearchResultActions,
): (target: EntryReference | null, origin?: ContextMenuOrigin) => ContextMenuItem[] {
  const renderClipboardItems = useClipboardMenuItems();
  const { isPinned, pin, unpin } = usePinnedFolders();
  const currentLocation = useDirectoryBrowsing(selectTabLocation);

  return (target, origin = "folder") => {
    const clipboardItems = renderClipboardItems(target, origin);
    const folderPath = target ? (target.kind === "directory" ? target.path : null) : currentLocation;
    const pinItems: ContextMenuItem[] = [];
    if (folderPath !== null) {
      pinItems.push(
        isPinned(folderPath)
          ? { label: "Unpin from sidebar", onSelect: () => unpin(folderPath) }
          : { label: "Pin to sidebar", onSelect: () => pin(folderPath) },
      );
    }
    const openItems: ContextMenuItem[] =
      origin === "search" && target
        ? [
            { label: "Open", shortcut: "Enter", onSelect: () => searchActions.open(target) },
            { label: "Show in folder", shortcut: "Ctrl+Enter", onSelect: () => searchActions.showInFolder(target) },
          ]
        : [];
    return joinSections([openItems, clipboardItems, pinItems]);
  };
}
