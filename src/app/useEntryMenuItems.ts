import type { ContextMenuItem } from "../shared/components/ContextMenu";
import type { EntryReference } from "../file-operations";
import { useClipboardMenuItems } from "../file-clipboard";
import { selectTabLocation, useDirectoryBrowsing } from "../directory-browsing";
import { isRemoteLocation } from "../shared/locations";
import { usePinnedFolders } from "./usePinnedFolders";

export function useEntryMenuItems(): (target: EntryReference | null) => ContextMenuItem[] {
  const renderClipboardItems = useClipboardMenuItems();
  const { isPinned, pin, unpin } = usePinnedFolders();
  const currentLocation = useDirectoryBrowsing(selectTabLocation);

  return (target) => {
    const isServerTarget = isRemoteLocation(target?.path ?? currentLocation ?? "");
    const clipboardItems = isServerTarget ? [] : renderClipboardItems(target);
    const folderPath = target ? (target.kind === "directory" ? target.path : null) : currentLocation;
    if (folderPath === null) return clipboardItems;

    const pinItem: ContextMenuItem = isPinned(folderPath)
      ? { label: "Unpin from sidebar", onSelect: () => unpin(folderPath) }
      : { label: "Pin to sidebar", onSelect: () => pin(folderPath) };
    return clipboardItems.length > 0 ? [...clipboardItems, "separator", pinItem] : [pinItem];
  };
}
