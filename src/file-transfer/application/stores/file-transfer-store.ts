import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  ConflictDecision,
  ExternalDragEvent,
  TransferConflict,
  TransferEvent,
  TransferFinished,
  TransferMode,
  TransferProgress,
  TransferRequest,
} from "../../domain/entities/transfer";
import type { FileTransferGateway } from "../ports/file-transfer-gateway";
import { connectionIdOf, formatRemoteLocation, isRemoteLocation, nameOf, parentFoldersOf } from "../../../shared/locations";
import { createHoverOpenTimer } from "../../../shared/drag-and-drop/hover-open-timer";

export interface ActiveTransfer {
  id: string;
  mode: TransferMode;
  itemCount: number;
  destinationDirectory: string;
  /** How the destination is named to the person, such as "Production/var/www". */
  destinationLabel: string;
  startedAtMillis: number;
  progress: TransferProgress | null;
  pendingConflict: TransferConflict | null;
}

/** A copy made only so that a file can be opened. It is not recorded for undo, not announced and reloads no folder. */
export interface OpeningCopyOptions {
  forOpening: true;
  /** Called once the copy has ended, whatever the outcome. Only a copy that finished opens. */
  onFinished: (result: TransferFinished) => void;
}

export type TransferOptions = OpeningCopyOptions | { forOpening?: false };

export interface FileTransferState {
  transfers: ActiveTransfer[];
  externalDropTarget: string | null;
  /** How the external drop target is named to the person. */
  externalDropLabel: string | null;
  /** Resolves to false when the transfer could not be started. */
  startTransfer: (request: TransferRequest, options?: TransferOptions) => Promise<boolean>;
  cancelTransfer: (transferId: string) => Promise<void>;
  resolveConflict: (transferId: string, decision: ConflictDecision) => Promise<void>;
  handleEvent: (event: TransferEvent) => void;
  handleExternalDrag: (event: ExternalDragEvent) => void;
}

export type FileTransferStore = StoreApi<FileTransferState>;

export interface FinishedTransfer {
  request: TransferRequest;
  result: TransferFinished;
}

export interface FileTransferDependencies {
  gateway: FileTransferGateway;
  /** Reloads the folders a transfer touched, and every local folder. */
  refreshDirectory: (touchedFolders: string[]) => Promise<void>;
  resolveDropTargetAt: (x: number, y: number) => string | null;
  currentDirectoryPath: () => string | null;
  isDropBlockedAt?: (x: number, y: number) => boolean;
  /** The tab under a point, so a drag held over an inactive tab opens it. */
  resolveTabIdAt?: (x: number, y: number) => string | null;
  openTab?: (tabId: string) => void;
  notify: (message: string, tone: "info" | "error") => void;
  onTransferFinished?: (finished: FinishedTransfer) => void;
  /** How a location is named to the person. Defaults to its plain name. */
  describeLocation?: (location: string) => string;
  /** Called with a server path when the transfer lost that server, so its tabs show as disconnected. */
  onNotConnected?: (path: string) => void;
  now?: () => number;
}

function eventTransferId(event: TransferEvent): string {
  switch (event.type) {
    case "progress":
      return event.progress.transferId;
    case "conflict":
      return event.conflict.transferId;
    case "finished":
      return event.finished.transferId;
  }
}

function isConnectionLost(result: TransferFinished): boolean {
  return result.errorKind === "notConnected" || result.failed.some((failure) => failure.kind === "notConnected");
}

interface PendingTransfer {
  request: TransferRequest;
  options: TransferOptions;
}

export function createFileTransferStore({
  gateway,
  refreshDirectory,
  resolveDropTargetAt,
  currentDirectoryPath,
  isDropBlockedAt = () => false,
  resolveTabIdAt = () => null,
  openTab = () => undefined,
  notify,
  onTransferFinished,
  describeLocation = nameOf,
  onNotConnected = () => undefined,
  now = Date.now,
}: FileTransferDependencies): FileTransferStore {
  const pendingTransfers = new Map<string, PendingTransfer>();
  const eventsBeforeRegistration = new Map<string, TransferEvent[]>();
  let lastExternalDrag: ExternalDragEvent | null = null;

  /** Only one server involved can be named for sure. With two, the reload of the tabs finds out which one is down. */
  function handleLostConnection(request: TransferRequest, result: TransferFinished) {
    const serverPaths = [request.destinationDirectory, ...request.sources].filter(isRemoteLocation);
    const connectionIds = new Set(serverPaths.map(connectionIdOf));
    const [connectionId] = connectionIds;
    if (connectionIds.size === 1 && connectionId !== null) onNotConnected(formatRemoteLocation(connectionId, []));
    const verb = request.mode === "copy" ? "copied" : "moved";
    notify(`The connection was lost. ${result.transferredFiles} file(s) were ${verb} before that.`, "error");
  }

  function reportOpeningOutcome(request: TransferRequest, result: TransferFinished) {
    if (isConnectionLost(result)) {
      handleLostConnection(request, result);
      return;
    }
    if (result.error) {
      notify(result.error, "error");
      return;
    }
    const [firstFailure] = result.failed;
    if (firstFailure) notify(`The file could not be opened: ${firstFailure.message}`, "error");
  }

  function describeOutcome(request: TransferRequest, result: TransferFinished) {
    if (result.error) {
      notify(result.error, "error");
      return;
    }
    const [firstFailure] = result.failed;
    if (firstFailure) {
      notify(
        `${result.failed.length} item(s) could not be ${request.mode === "copy" ? "copied" : "moved"}: ${firstFailure.message}`,
        "error",
      );
    } else if (result.cancelled) {
      notify("Transfer cancelled", "info");
    } else if (result.transferredFiles > 0) {
      const verb = request.mode === "copy" ? "Copied" : "Moved";
      notify(`${verb} ${result.transferredFiles} file(s)`, "info");
    }
  }

  return createStore<FileTransferState>((set, get) => {
    const tabOpening = createHoverOpenTimer({
      open: openTab,
      reevaluate: () => {
        if (lastExternalDrag !== null) get().handleExternalDrag(lastExternalDrag);
      },
    });

    function updateTransfer(transferId: string, update: (transfer: ActiveTransfer) => ActiveTransfer) {
      set(({ transfers }) => ({
        transfers: transfers.map((transfer) => (transfer.id === transferId ? update(transfer) : transfer)),
      }));
    }

    function finish(result: TransferFinished) {
      const pending = pendingTransfers.get(result.transferId);
      pendingTransfers.delete(result.transferId);
      set(({ transfers }) => ({
        transfers: transfers.filter((transfer) => transfer.id !== result.transferId),
      }));
      if (pending?.options.forOpening) {
        reportOpeningOutcome(pending.request, result);
        pending.options.onFinished(result);
        return;
      }
      void refreshDirectory(pending ? [pending.request.destinationDirectory, ...parentFoldersOf(pending.request.sources)] : []);
      if (pending) {
        if (isConnectionLost(result)) handleLostConnection(pending.request, result);
        else describeOutcome(pending.request, result);
        onTransferFinished?.({ request: pending.request, result });
      }
    }

    return {
      transfers: [],
      externalDropTarget: null,
      externalDropLabel: null,

      startTransfer: async (request, options = { forOpening: false }) => {
        let transferId: string;
        try {
          transferId = await gateway.startTransfer(request);
        } catch {
          notify("Could not start the transfer", "error");
          return false;
        }
        pendingTransfers.set(transferId, { request, options });
        set(({ transfers }) => ({
          transfers: [
            ...transfers,
            {
              id: transferId,
              mode: request.mode,
              itemCount: request.sources.length,
              destinationDirectory: request.destinationDirectory,
              destinationLabel: describeLocation(request.destinationDirectory),
              startedAtMillis: now(),
              progress: null,
              pendingConflict: null,
            },
          ],
        }));
        for (const event of eventsBeforeRegistration.get(transferId) ?? []) get().handleEvent(event);
        eventsBeforeRegistration.delete(transferId);
        return true;
      },

      cancelTransfer: (transferId) => gateway.cancelTransfer(transferId),

      resolveConflict: async (transferId, decision) => {
        updateTransfer(transferId, (transfer) => ({ ...transfer, pendingConflict: null }));
        await gateway.resolveConflict(transferId, decision);
      },

      handleEvent: (event) => {
        const transferId = eventTransferId(event);
        if (!pendingTransfers.has(transferId)) {
          eventsBeforeRegistration.set(transferId, [
            ...(eventsBeforeRegistration.get(transferId) ?? []),
            event,
          ]);
          return;
        }
        if (event.type === "progress") {
          updateTransfer(transferId, (transfer) => ({ ...transfer, progress: event.progress }));
        } else if (event.type === "conflict") {
          updateTransfer(transferId, (transfer) => ({ ...transfer, pendingConflict: event.conflict }));
        } else {
          finish(event.finished);
        }
      },

      handleExternalDrag: (event) => {
        if (event.type === "leave") {
          lastExternalDrag = null;
          tabOpening.cancel();
          set({ externalDropTarget: null, externalDropLabel: null });
          return;
        }
        const { x, y } = event.position;
        const target = isDropBlockedAt(x, y) ? null : (resolveDropTargetAt(x, y) ?? currentDirectoryPath());
        if (event.type !== "drop") {
          lastExternalDrag = event;
          tabOpening.hover(target === null ? null : resolveTabIdAt(x, y));
          set({ externalDropTarget: target, externalDropLabel: target === null ? null : describeLocation(target) });
          return;
        }
        lastExternalDrag = null;
        tabOpening.cancel();
        set({ externalDropTarget: null, externalDropLabel: null });
        if (target !== null && event.paths.length > 0) {
          void get().startTransfer({ sources: event.paths, destinationDirectory: target, mode: "copy" });
        }
      },
    };
  });
}
