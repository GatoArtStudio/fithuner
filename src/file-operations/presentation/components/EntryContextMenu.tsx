import { ContextMenu, type ContextMenuItem } from "../../../shared/components/ContextMenu";
import { isRemoteLocation } from "../../../shared/locations";
import type { EntryReference } from "../../domain/entities/file-operation";
import type { ContextMenuOrigin } from "../../application/stores/file-operations-store";
import { useFileOperations } from "../context/FileOperationsContext";

interface EntryContextMenuProps {
  /** Items the app adds for the target, shown above Rename and the deletion items. */
  renderExtraItems?: (target: EntryReference | null, origin: ContextMenuOrigin) => ContextMenuItem[];
}

export function EntryContextMenu({ renderExtraItems }: EntryContextMenuProps) {
  const request = useFileOperations((state) => state.contextMenu);
  const close = useFileOperations((state) => state.closeContextMenu);
  const openEntry = useFileOperations((state) => state.openEntry);
  const createEntry = useFileOperations((state) => state.createEntry);
  const startRename = useFileOperations((state) => state.startRename);
  const trashSelected = useFileOperations((state) => state.trashSelected);
  const requestPermanentDelete = useFileOperations((state) => state.requestPermanentDelete);

  if (!request) return null;

  const { target, origin } = request;
  const isSearchResult = origin === "search";
  const creationItems: ContextMenuItem[] = [
    { label: "New folder", shortcut: "Ctrl+Shift+N", onSelect: () => void createEntry("directory") },
    { label: "New file", shortcut: "Ctrl+Alt+N", onSelect: () => void createEntry("file") },
  ];

  const extraItems = renderExtraItems?.(target, origin) ?? [];
  const extraSection: ContextMenuItem[] = extraItems.length > 0 ? [...extraItems, "separator"] : [];
  const isServerTarget = target !== null && isRemoteLocation(target.path);
  // Search results open through the extra items, which also open folders in place of navigating to them.
  const openItems: ContextMenuItem[] =
    target?.kind === "file" && !isSearchResult
      ? [{ label: "Open", shortcut: "Enter", onSelect: () => void openEntry(target.path) }, "separator"]
      : [];
  const deletionItems: ContextMenuItem[] = [
    ...(isServerTarget ? [] : [{ label: "Move to trash", shortcut: "Delete", onSelect: () => void trashSelected() }]),
    {
      label: "Delete permanently",
      shortcut: "Shift+Delete",
      isDanger: true,
      onSelect: requestPermanentDelete,
    },
  ];
  const items: ContextMenuItem[] = target
    ? [
        ...openItems,
        ...extraSection,
        { label: "Rename", shortcut: "F2", onSelect: () => startRename(target.path) },
        ...deletionItems,
        ...(isSearchResult ? [] : ["separator" as const, ...creationItems]),
      ]
    : [...extraSection, ...creationItems];

  return <ContextMenu x={request.x} y={request.y} items={items} onClose={close} />;
}
