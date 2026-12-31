import type { ContextMenuItem } from "../../../shared/components/ContextMenu";
import type { ContextMenuOrigin } from "../../../file-operations";
import { useFileClipboard } from "../context/FileClipboardContext";

export interface ClipboardMenuTarget {
  path: string;
  kind: "file" | "directory";
}

/**
 * Search results have no current folder to paste into, so a file result gets no Paste,
 * and a folder result gets only Paste into folder.
 */
export function useClipboardMenuItems(): (target: ClipboardMenuTarget | null, origin?: ContextMenuOrigin) => ContextMenuItem[] {
  const copySelected = useFileClipboard((state) => state.copySelected);
  const cutSelected = useFileClipboard((state) => state.cutSelected);
  const paste = useFileClipboard((state) => state.paste);

  return (target, origin = "folder") => {
    if (!target) return [{ label: "Paste", shortcut: "Ctrl+V", onSelect: () => void paste() }];

    const items: ContextMenuItem[] = [
      { label: "Cut", shortcut: "Ctrl+X", onSelect: () => void cutSelected() },
      { label: "Copy", shortcut: "Ctrl+C", onSelect: () => void copySelected() },
    ];
    if (target.kind === "directory") {
      items.push({ label: "Paste into folder", onSelect: () => void paste(target.path) });
    } else if (origin === "folder") {
      items.push({ label: "Paste", shortcut: "Ctrl+V", onSelect: () => void paste() });
    }
    return items;
  };
}
