import { createStore, type StoreApi } from "zustand/vanilla";
import type { TrashError, TrashOutcome, TrashedEntry } from "../../domain/entities/trashed-entry";
import {
  describeDeleted,
  describeFailure,
  describeRestored,
  type TrashAction,
} from "../../domain/services/trash-messages";
import type { TrashGateway } from "../ports/trash-gateway";

export type TrashStatus = "idle" | "loading" | "ready" | "error";

export interface PendingPurge {
  ids: string[];
  isEmptying: boolean;
}

export interface TrashState {
  isAvailable: boolean | null;
  entries: TrashedEntry[];
  status: TrashStatus;
  errorMessage: string | null;
  isBusy: boolean;
  pendingPurge: PendingPurge | null;
  loadAvailability: () => Promise<void>;
  load: () => Promise<void>;
  restore: (ids: string[]) => Promise<void>;
  requestPurge: (ids: string[]) => void;
  requestEmpty: () => void;
  confirmPurge: () => Promise<void>;
  cancelPurge: () => void;
  openSystemTrash: () => Promise<void>;
}

export type TrashStore = StoreApi<TrashState>;

export interface TrashDependencies {
  gateway: TrashGateway;
  onRestored: () => Promise<void> | void;
  notify: (message: string, tone: "info" | "error") => void;
}

const UNEXPECTED_ERROR: TrashError = { kind: "unexpected", message: "Something went wrong with the trash" };

function toTrashError(failure: unknown): TrashError {
  if (typeof failure === "object" && failure !== null && "kind" in failure && "message" in failure) {
    return failure as TrashError;
  }
  return UNEXPECTED_ERROR;
}

export function createTrashStore({ gateway, onRestored, notify }: TrashDependencies): TrashStore {
  let latestLoadId = 0;

  return createStore<TrashState>((set, get) => {
    function reportOutcome(action: TrashAction, outcome: TrashOutcome, describeSuccess: (count: number) => string) {
      if (outcome.succeeded.length > 0) notify(describeSuccess(outcome.succeeded.length), "info");
      const [firstFailure] = outcome.failed;
      if (firstFailure) notify(describeFailure(action, firstFailure, outcome.failed.length), "error");
    }

    async function runExclusive(
      action: TrashAction,
      run: () => Promise<TrashOutcome>,
      describeSuccess: (count: number) => string,
    ) {
      if (get().isBusy) return;
      set({ isBusy: true });
      try {
        reportOutcome(action, await run(), describeSuccess);
      } catch (failure) {
        notify(toTrashError(failure).message, "error");
      } finally {
        set({ isBusy: false });
      }
      await get().load();
    }

    return {
      isAvailable: null,
      entries: [],
      status: "idle",
      errorMessage: null,
      isBusy: false,
      pendingPurge: null,

      loadAvailability: async () => {
        try {
          set({ isAvailable: await gateway.isTrashViewAvailable() });
        } catch (failure) {
          set({ isAvailable: false });
          notify(toTrashError(failure).message, "error");
        }
      },

      load: async () => {
        const loadId = ++latestLoadId;
        set({ status: get().status === "ready" ? "ready" : "loading", errorMessage: null });
        try {
          const entries = await gateway.listTrash();
          if (loadId !== latestLoadId) return;
          set({ entries, status: "ready" });
        } catch (failure) {
          if (loadId !== latestLoadId) return;
          set({ status: "error", errorMessage: toTrashError(failure).message });
        }
      },

      restore: async (ids) => {
        if (ids.length === 0 || get().status === "error") return;
        await runExclusive(
          "restore",
          async () => {
            const outcome = await gateway.restoreEntries(ids);
            if (outcome.succeeded.length > 0) await onRestored();
            return outcome;
          },
          describeRestored,
        );
      },

      requestPurge: (ids) => {
        if (get().isBusy || get().status === "error" || ids.length === 0) return;
        set({ pendingPurge: { ids: [...ids], isEmptying: false } });
      },

      requestEmpty: () => {
        const ids = get().entries.map((entry) => entry.id);
        if (get().isBusy || get().status === "error" || ids.length === 0) return;
        set({ pendingPurge: { ids, isEmptying: true } });
      },

      confirmPurge: async () => {
        const pending = get().pendingPurge;
        if (!pending || get().isBusy) return;
        set({ pendingPurge: null });
        await runExclusive("delete", () => gateway.purgeEntries(pending.ids), describeDeleted);
      },

      cancelPurge: () => set({ pendingPurge: null }),

      openSystemTrash: async () => {
        try {
          await gateway.openSystemTrash();
        } catch (failure) {
          notify(toTrashError(failure).message, "error");
        }
      },
    };
  });
}
