import { createStore, type StoreApi } from "zustand/vanilla";
import { isRemoteLocation } from "../../../shared/locations";
import type { ClipboardIntent } from "../../domain/entities/clipboard";
import { chooseClipboardSource, snapshotOf, type InternalClipboard } from "../../domain/services/choose-clipboard-source";
import type { FileClipboardGateway } from "../ports/file-clipboard-gateway";

export interface FileClipboardState {
  cutPaths: string[];
  /** Server files copied or cut in Fithuner. They never reach the system clipboard. */
  internal: InternalClipboard | null;
  copySelected: () => Promise<void>;
  cutSelected: () => Promise<void>;
  paste: (targetDirectory?: string) => Promise<void>;
}

export type FileClipboardStore = StoreApi<FileClipboardState>;

export interface FileClipboardDependencies {
  gateway: FileClipboardGateway;
  directory: {
    selectedPaths: () => string[];
    currentDirectoryPath: () => string | null;
  };
  startTransfer: (request: {
    sources: string[];
    destinationDirectory: string;
    mode: "copy" | "move";
  }) => Promise<void>;
  notifyError: (message: string) => void;
}

export function createFileClipboardStore({
  gateway,
  directory,
  startTransfer,
  notifyError,
}: FileClipboardDependencies): FileClipboardStore {
  return createStore<FileClipboardState>((set, get) => {
    async function placeServerSelection(paths: string[], intent: ClipboardIntent) {
      try {
        const system = await gateway.readFiles();
        set({
          internal: { paths, intent, systemSnapshot: snapshotOf(system) },
          cutPaths: intent === "cut" ? paths : [],
        });
      } catch {
        notifyError("Could not access the clipboard");
      }
    }

    async function placeSystemSelection(paths: string[], intent: ClipboardIntent) {
      try {
        await gateway.placeFiles(paths, intent);
        set({ cutPaths: intent === "cut" ? paths : [], internal: null });
      } catch {
        notifyError("Could not access the clipboard");
      }
    }

    async function placeSelection(intent: ClipboardIntent) {
      const paths = directory.selectedPaths();
      if (paths.length === 0) return;
      if (paths.some(isRemoteLocation)) {
        await placeServerSelection(paths, intent);
        return;
      }
      await placeSystemSelection(paths, intent);
    }

    return {
      cutPaths: [],
      internal: null,

      copySelected: () => placeSelection("copy"),
      cutSelected: () => placeSelection("cut"),

      paste: async (targetDirectory) => {
        const destinationDirectory = targetDirectory ?? directory.currentDirectoryPath();
        if (destinationDirectory === null) return;

        let systemFiles;
        try {
          systemFiles = await gateway.readFiles();
        } catch {
          notifyError("Could not read the clipboard");
          return;
        }

        const source = chooseClipboardSource(get().internal, systemFiles);
        if (source === "none") return;

        if (source === "internal") {
          const { internal } = get();
          if (internal === null) return;
          const isCut = internal.intent === "cut";
          await startTransfer({ sources: internal.paths, destinationDirectory, mode: isCut ? "move" : "copy" });
          if (isCut) set({ cutPaths: [], internal: null });
          return;
        }

        if (get().internal !== null) set({ cutPaths: [], internal: null });
        const isCut = systemFiles.intent === "cut";
        await startTransfer({
          sources: systemFiles.paths,
          destinationDirectory,
          mode: isCut ? "move" : "copy",
        });
        if (isCut) {
          set({ cutPaths: [] });
          await gateway.clearCutMarker().catch(() => undefined);
        }
      },
    };
  });
}
