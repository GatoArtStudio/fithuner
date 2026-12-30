import { describe, expect, it, vi } from "vitest";
import type { TrashedEntry, TrashOutcome } from "../../domain/entities/trashed-entry";
import type { TrashGateway } from "../ports/trash-gateway";
import { createTrashStore } from "./trash-store";

function entry(id: string, name = `${id}.txt`): TrashedEntry {
  return {
    id,
    name,
    originalPath: `/home/ana/${name}`,
    originalParentPath: "/home/ana",
    deletedAtMillis: null,
    kind: "file",
    sizeInBytes: 10,
  };
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<TrashGateway> = {}) {
  const gateway: TrashGateway = {
    isTrashViewAvailable: vi.fn().mockResolvedValue(true),
    listTrash: vi.fn().mockResolvedValue([entry("a"), entry("b")]),
    restoreEntries: vi.fn().mockResolvedValue({ succeeded: ["a"], failed: [] } satisfies TrashOutcome),
    purgeEntries: vi.fn().mockResolvedValue({ succeeded: ["a"], failed: [] } satisfies TrashOutcome),
    openSystemTrash: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  const onRestored = vi.fn().mockResolvedValue(undefined);
  const notify = vi.fn();
  const store = createTrashStore({ gateway, onRestored, notify });
  return { store, gateway, onRestored, notify };
}

describe("trash store", () => {
  it("loads the entries in the order the backend returns them", async () => {
    const { store } = setup();

    await store.getState().load();

    expect(store.getState().entries.map((item) => item.id)).toEqual(["a", "b"]);
    expect(store.getState().status).toBe("ready");
  });

  it("ignores a late response that is older than the latest load", async () => {
    const older = deferred<TrashedEntry[]>();
    const newer = deferred<TrashedEntry[]>();
    const listTrash = vi.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const { store } = setup({ listTrash });

    const firstLoad = store.getState().load();
    const secondLoad = store.getState().load();
    newer.resolve([entry("new")]);
    await secondLoad;
    older.resolve([entry("old")]);
    await firstLoad;

    expect(store.getState().entries.map((item) => item.id)).toEqual(["new"]);
  });

  it("keeps the visible list while a reload is running", async () => {
    const reload = deferred<TrashedEntry[]>();
    const listTrash = vi.fn().mockResolvedValueOnce([entry("a")]).mockReturnValueOnce(reload.promise);
    const { store } = setup({ listTrash });
    await store.getState().load();

    const pending = store.getState().load();

    expect(store.getState().status).toBe("ready");
    expect(store.getState().entries.map((item) => item.id)).toEqual(["a"]);
    reload.resolve([]);
    await pending;
  });

  it("does not restore, purge or empty the entries that a failed reload left behind", async () => {
    const { store, gateway } = setup();
    await store.getState().load();
    vi.mocked(gateway.listTrash).mockRejectedValueOnce({ kind: "unavailable", message: "The trash is locked" });
    await store.getState().load();

    await store.getState().restore(["a"]);
    store.getState().requestPurge(["a"]);
    store.getState().requestEmpty();

    expect(store.getState().entries.map((item) => item.id)).toEqual(["a", "b"]);
    expect(gateway.restoreEntries).not.toHaveBeenCalled();
    expect(store.getState().pendingPurge).toBeNull();
  });

  it("shows the error message when the list cannot be read", async () => {
    const { store } = setup({
      listTrash: vi.fn().mockRejectedValue({ kind: "unavailable", message: "The trash is locked" }),
    });

    await store.getState().load();

    expect(store.getState().status).toBe("error");
    expect(store.getState().errorMessage).toBe("The trash is locked");
  });

  it("restores the given ids, reports the success and refreshes the open folders", async () => {
    const { store, gateway, onRestored, notify } = setup({
      restoreEntries: vi.fn().mockResolvedValue({ succeeded: ["a", "b", "c"], failed: [] }),
    });

    await store.getState().restore(["a", "b", "c"]);

    expect(gateway.restoreEntries).toHaveBeenCalledWith(["a", "b", "c"]);
    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith("Restored 3 items", "info");
  });

  it("reports partial failures with the first name and how many more failed", async () => {
    const { store, notify } = setup({
      restoreEntries: vi.fn().mockResolvedValue({
        succeeded: ["b"],
        failed: [
          { id: "a", name: "a.txt", error: { kind: "alreadyExists", message: "A file with that name exists" } },
          { id: "c", name: "c.txt", error: { kind: "notFound", message: "Gone" } },
          { id: "d", name: "d.txt", error: { kind: "notFound", message: "Gone" } },
        ],
      }),
    });

    await store.getState().restore(["a", "b", "c", "d"]);

    expect(notify).toHaveBeenCalledWith("Restored 1 item", "info");
    expect(notify).toHaveBeenCalledWith(
      'Could not restore "a.txt": A file with that name exists (and 2 more)',
      "error",
    );
  });

  it("does not refresh the folders when nothing was restored", async () => {
    const { store, onRestored } = setup({
      restoreEntries: vi.fn().mockResolvedValue({
        succeeded: [],
        failed: [{ id: "a", name: "a.txt", error: { kind: "notFound", message: "Gone" } }],
      }),
    });

    await store.getState().restore(["a"]);

    expect(onRestored).not.toHaveBeenCalled();
  });

  it("reports a rejected restore instead of swallowing it", async () => {
    const { store, notify } = setup({
      restoreEntries: vi.fn().mockRejectedValue({ kind: "unavailable", message: "The trash is busy" }),
    });

    await store.getState().restore(["a"]);

    expect(notify).toHaveBeenCalledWith("The trash is busy", "error");
    expect(store.getState().isBusy).toBe(false);
  });

  it("never purges without a confirmation", async () => {
    const { store, gateway } = setup();
    await store.getState().load();

    store.getState().requestPurge(["a"]);

    expect(store.getState().pendingPurge).toEqual({ ids: ["a"], isEmptying: false });
    expect(gateway.purgeEntries).not.toHaveBeenCalled();
  });

  it("purges only after confirmation and clears the request when cancelled", async () => {
    const { store, gateway } = setup();
    store.getState().requestPurge(["a"]);

    store.getState().cancelPurge();
    expect(store.getState().pendingPurge).toBeNull();

    store.getState().requestPurge(["a"]);
    await store.getState().confirmPurge();
    expect(gateway.purgeEntries).toHaveBeenCalledWith(["a"]);
  });

  it("empties only the ids listed when the request was made", async () => {
    const { store, gateway } = setup();
    await store.getState().load();
    store.getState().requestEmpty();
    vi.mocked(gateway.listTrash).mockResolvedValueOnce([entry("a"), entry("b"), entry("late")]);

    await store.getState().confirmPurge();

    expect(gateway.purgeEntries).toHaveBeenCalledWith(["a", "b"]);
  });

  it("does not open an empty confirmation when the trash is empty", async () => {
    const { store } = setup();

    store.getState().requestEmpty();

    expect(store.getState().pendingPurge).toBeNull();
  });

  it("ignores a second restore while one is running", async () => {
    const running = deferred<TrashOutcome>();
    const restoreEntries = vi.fn().mockReturnValue(running.promise);
    const { store } = setup({ restoreEntries });

    const first = store.getState().restore(["a"]);
    await store.getState().restore(["b"]);
    running.resolve({ succeeded: ["a"], failed: [] });
    await first;

    expect(restoreEntries).toHaveBeenCalledTimes(1);
  });

  it("ignores a purge requested while a restore is running", async () => {
    const running = deferred<TrashOutcome>();
    const { store, gateway } = setup({ restoreEntries: vi.fn().mockReturnValue(running.promise) });

    const restoring = store.getState().restore(["a"]);
    store.getState().requestPurge(["b"]);
    running.resolve({ succeeded: ["a"], failed: [] });
    await restoring;

    expect(store.getState().pendingPurge).toBeNull();
    expect(gateway.purgeEntries).not.toHaveBeenCalled();
  });

  it("reports a failure to open the system trash", async () => {
    const { store, notify } = setup({
      openSystemTrash: vi.fn().mockRejectedValue({ kind: "unavailable", message: "No file manager" }),
    });

    await store.getState().openSystemTrash();

    expect(notify).toHaveBeenCalledWith("No file manager", "error");
  });

  it("treats a failed availability check as unavailable and says why", async () => {
    const { store, notify } = setup({
      isTrashViewAvailable: vi.fn().mockRejectedValue({ kind: "unexpected", message: "Probe failed" }),
    });

    await store.getState().loadAvailability();

    expect(store.getState().isAvailable).toBe(false);
    expect(notify).toHaveBeenCalledWith("Probe failed", "error");
  });
});
