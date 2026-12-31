import { ContextMenu, type ContextMenuItem } from "../../../shared/components/ContextMenu";
import { isRemoteLocation } from "../../../shared/locations";
import type { EntryReference } from "../../domain/entities/file-operation";
import { useFileOperations } from "../context/FileOperationsContext";

interface EntryContextMenuProps {
  renderExtraItems?: (target: EntryReference | null) => ContextMenuItem[];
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

  const creationItems: ContextMenuItem[] = [
    { label: "New folder", shortcut: "Ctrl+Shift+N", onSelect: () => void createEntry("directory") },
    { label: "New file", shortcut: "Ctrl+Alt+N", onSelect: () => void createEntry("file") },
  ];

  const { target } = request;
  const extraItems = renderExtraItems?.(target) ?? [];
  const extraSection: ContextMenuItem[] = extraItems.length > 0 ? [...extraItems, "separator"] : [];
  const isServerTarget = target !== null && isRemoteLocation(target.path);
  const openItems: ContextMenuItem[] =
    target?.kind === "file"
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
        "separator",
        ...creationItems,
      ]
    : [...extraSection, ...creationItems];

  return <ContextMenu x={request.x} y={request.y} items={items} onClose={close} />;
}
