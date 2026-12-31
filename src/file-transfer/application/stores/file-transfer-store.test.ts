import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  TransferConflict,
  TransferFinished,
  TransferProgress,
  TransferRequest,
} from "../../domain/entities/transfer";
import type { FileTransferGateway } from "../ports/file-transfer-gateway";
import { createFileTransferStore } from "./file-transfer-store";

const request: TransferRequest = {
  sources: ["/src/a.txt", "/src/b.txt"],
  destinationDirectory: "/dest",
  mode: "copy",
};

const progress: TransferProgress = {
  transferId: "t1",
  bytesDone: 50,
  bytesTotal: 100,
  filesDone: 1,
  filesTotal: 2,
  currentPath: "/src/b.txt",
};

const finished: TransferFinished = {
  transferId: "t1",
  transferredFiles: 2,
  skipped: [],
  failed: [],
  cancelled: false,
  transferred: [],
  errorKind: null,
  error: null,
};

function setup(gatewayOverrides: Partial<FileTransferGateway> = {}, blockedAt = false) {
  const gateway: FileTransferGateway = {
    startTransfer: vi.fn().mockResolvedValue("t1"),
    cancelTransfer: vi.fn().mockResolvedValue(undefined),
    resolveConflict: vi.fn().mockResolvedValue(undefined),
    subscribeToTransfers: vi.fn(),
    subscribeToExternalDrags: vi.fn(),
    ...gatewayOverrides,
  };
  const refreshDirectory = vi.fn().mockResolvedValue(undefined);
  const notify = vi.fn();
  const onTransferFinished = vi.fn();
  const store = createFileTransferStore({
    gateway,
    refreshDirectory,
    resolveDropTargetAt: (x) => (x < 100 ? "/hovered" : null),
    currentDirectoryPath: () => "/current",
    isDropBlockedAt: blockedAt ? () => blockedAt : undefined,
    notify,
    onTransferFinished,
    now: () => 1000,
  });
  return { store, gateway, refreshDirectory, notify, onTransferFinished };
}

describe("file transfer store", () => {
  it("registers a started transfer and tracks its progress", async () => {
    const { store } = setup();

    await store.getState().startTransfer(request);
    store.getState().handleEvent({ type: "progress", progress });

    const [transfer] = store.getState().transfers;
    expect(transfer).toMatchObject({ id: "t1", mode: "copy", itemCount: 2, startedAtMillis: 1000 });
    expect(transfer.progress).toEqual(progress);
  });

  it("replays events that arrive before the start call resolves", async () => {
    const { store } = setup();

    store.getState().handleEvent({ type: "progress", progress });
    expect(store.getState().transfers).toEqual([]);
    await store.getState().startTransfer(request);

    expect(store.getState().transfers[0].progress).toEqual(progress);
  });

  it("keeps the conflict until it is resolved and forwards the decision", async () => {
    const { store, gateway } = setup();
    await store.getState().startTransfer(request);
    const conflict: TransferConflict = {
      transferId: "t1",
      source: "/src/a.txt",
      target: "/dest/a.txt",
      sourceInfo: { kind: "file", sizeInBytes: 1, modifiedAtMillis: null },
      targetInfo: { kind: "file", sizeInBytes: 2, modifiedAtMillis: null },
    };

    store.getState().handleEvent({ type: "conflict", conflict });
    expect(store.getState().transfers[0].pendingConflict).toEqual(conflict);

    await store.getState().resolveConflict("t1", { resolution: "replace", applyToAll: true });
    expect(store.getState().transfers[0].pendingConflict).toBeNull();
    expect(gateway.resolveConflict).toHaveBeenCalledWith("t1", { resolution: "replace", applyToAll: true });
  });

  it("removes the transfer, refreshes the folder and reports success when finished", async () => {
    const { store, refreshDirectory, notify, onTransferFinished } = setup();
    await store.getState().startTransfer(request);

    store.getState().handleEvent({ type: "finished", finished });

    expect(store.getState().transfers).toEqual([]);
    expect(refreshDirectory).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("Copied 2 file(s)", "info");
    expect(onTransferFinished).toHaveBeenCalledWith({ request, result: finished });
  });

  it("reports failures as errors", async () => {
    const { store, notify } = setup();
    await store.getState().startTransfer(request);

    store.getState().handleEvent({
      type: "finished",
      finished: { ...finished, failed: [{ path: "/src/a.txt", message: "Permission denied", kind: "permissionDenied" }] },
    });

    expect(notify).toHaveBeenCalledWith("1 item(s) could not be copied: Permission denied", "error");
  });

  it("reports cancellation", async () => {
    const { store, notify } = setup();
    await store.getState().startTransfer(request);

    store.getState().handleEvent({ type: "finished", finished: { ...finished, cancelled: true } });

    expect(notify).toHaveBeenCalledWith("Transfer cancelled", "info");
  });

  it("notifies when the transfer cannot be started", async () => {
    const { store, notify } = setup({ startTransfer: vi.fn().mockRejectedValue(new Error("boom")) });

    await store.getState().startTransfer(request);

    expect(store.getState().transfers).toEqual([]);
    expect(notify).toHaveBeenCalledWith("Could not start the transfer", "error");
  });

  it("forwards cancellation to the gateway", async () => {
    const { store, gateway } = setup();

    await store.getState().cancelTransfer("t1");

    expect(gateway.cancelTransfer).toHaveBeenCalledWith("t1");
  });

  it("highlights the folder under an external drag and falls back to the current folder", () => {
    const { store } = setup();

    store.getState().handleExternalDrag({ type: "over", position: { x: 10, y: 10 } });
    expect(store.getState().externalDropTarget).toBe("/hovered");

    store.getState().handleExternalDrag({ type: "over", position: { x: 500, y: 10 } });
    expect(store.getState().externalDropTarget).toBe("/current");

    store.getState().handleExternalDrag({ type: "leave" });
    expect(store.getState().externalDropTarget).toBeNull();
  });

  it("shows no highlight and copies nothing over a blocked area, not even into the current folder", async () => {
    const { store, gateway } = setup({}, true);

    store.getState().handleExternalDrag({ type: "over", position: { x: 500, y: 10 } });
    expect(store.getState().externalDropTarget).toBeNull();

    store.getState().handleExternalDrag({ type: "drop", paths: ["/outside/a.txt"], position: { x: 500, y: 10 } });
    await Promise.resolve();

    expect(store.getState().externalDropTarget).toBeNull();
    expect(gateway.startTransfer).not.toHaveBeenCalled();
  });

  it("copies files dropped from another application into the hovered folder", async () => {
    const { store, gateway } = setup();

    store.getState().handleExternalDrag({ type: "drop", paths: ["/outside/a.txt"], position: { x: 10, y: 10 } });
    await vi.waitFor(() => expect(gateway.startTransfer).toHaveBeenCalled());

    expect(gateway.startTransfer).toHaveBeenCalledWith({
      sources: ["/outside/a.txt"],
      destinationDirectory: "/hovered",
      mode: "copy",
    });
    expect(store.getState().externalDropTarget).toBeNull();
  });
});

describe("a transfer whose connection was lost", () => {
  const SERVER_ROOT = "remote://abc/";
  const SERVER_FOLDER = "remote://abc/srv";

  function setupWithConnectionCallback() {
    const gateway: FileTransferGateway = {
      startTransfer: vi.fn().mockResolvedValue("t1"),
      cancelTransfer: vi.fn().mockResolvedValue(undefined),
      resolveConflict: vi.fn().mockResolvedValue(undefined),
      subscribeToTransfers: vi.fn(),
      subscribeToExternalDrags: vi.fn(),
    };
    const refreshDirectory = vi.fn().mockResolvedValue(undefined);
    const notify = vi.fn();
    const onNotConnected = vi.fn();
    const store = createFileTransferStore({
      gateway,
      refreshDirectory,
      resolveDropTargetAt: () => null,
      currentDirectoryPath: () => null,
      notify,
      onNotConnected,
    });
    return { store, refreshDirectory, notify, onNotConnected };
  }

  it("marks the server tab disconnected when the finished event says notConnected", async () => {
    const { store, onNotConnected, notify } = setupWithConnectionCallback();
    await store.getState().startTransfer({ sources: ["/home/ana/a.txt", "/home/ana/b.txt"], destinationDirectory: SERVER_FOLDER, mode: "copy" });

    store.getState().handleEvent({
      type: "finished",
      finished: {
        transferId: "t1",
        transferredFiles: 0,
        skipped: [],
        failed: [{ path: SERVER_FOLDER + "/a.txt", message: "Not connected", kind: "notConnected" }],
        cancelled: false,
        transferred: [],
        errorKind: "notConnected",
        error: "Not connected",
      },
    });

    expect(onNotConnected).toHaveBeenCalledTimes(1);
    expect(onNotConnected).toHaveBeenCalledWith(SERVER_ROOT);
    expect(notify).toHaveBeenCalledWith("The connection was lost. 0 file(s) were copied before that.", "error");
  });

  it("finds the server from the sources when the destination is local (an upload that lost its server)", async () => {
    const { store, onNotConnected } = setupWithConnectionCallback();
    const sources = [`${SERVER_FOLDER}/a.txt`, `${SERVER_FOLDER}/b.txt`];
    await store.getState().startTransfer({ sources, destinationDirectory: "/home/ana/down", mode: "copy" });

    store.getState().handleEvent({
      type: "finished",
      finished: {
        transferId: "t1",
        transferredFiles: 1,
        skipped: [],
        failed: [{ path: sources[1], message: "Not connected", kind: "notConnected" }],
        cancelled: false,
        transferred: [{ from: sources[0], to: "/home/ana/down/a.txt" }],
        errorKind: null,
        error: null,
      },
    });

    expect(onNotConnected).toHaveBeenCalledWith(SERVER_ROOT);
  });

  it("does not guess which server is down when two different servers are involved", async () => {
    const { store, onNotConnected, refreshDirectory, notify } = setupWithConnectionCallback();
    await store.getState().startTransfer({ sources: ["remote://abc/srv/a.txt"], destinationDirectory: "remote://xyz/data", mode: "copy" });

    store.getState().handleEvent({
      type: "finished",
      finished: {
        transferId: "t1",
        transferredFiles: 0,
        skipped: [],
        failed: [{ path: "remote://xyz/data/a.txt", message: "Not connected", kind: "notConnected" }],
        cancelled: false,
        transferred: [],
        errorKind: "notConnected",
        error: null,
      },
    });

    expect(onNotConnected).not.toHaveBeenCalled();
    expect(refreshDirectory).toHaveBeenCalledWith(["remote://xyz/data", "remote://abc/srv"]);
    expect(notify).toHaveBeenCalledWith("The connection was lost. 0 file(s) were copied before that.", "error");
  });

  it("does nothing about connections for other failures", async () => {
    const { store, onNotConnected, notify } = setupWithConnectionCallback();
    await store.getState().startTransfer({ sources: ["/home/ana/a.txt"], destinationDirectory: SERVER_ROOT, mode: "copy" });

    store.getState().handleEvent({
      type: "finished",
      finished: {
        transferId: "t1",
        transferredFiles: 0,
        skipped: [],
        failed: [{ path: "/home/ana/a.txt", message: "Permission denied", kind: "permissionDenied" }],
        cancelled: false,
        transferred: [],
        errorKind: null,
        error: null,
      },
    });

    expect(onNotConnected).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("1 item(s) could not be copied: Permission denied", "error");
  });
});

describe("a transfer made to open a file", () => {
  const openingRequest: TransferRequest = {
    sources: ["remote://abc/var/www/report.pdf"],
    destinationDirectory: "/tmp/fithuner-open/one",
    mode: "copy",
  };

  function finishedOpening(overrides: Partial<TransferFinished>): TransferFinished {
    return {
      transferId: "t1",
      transferredFiles: 1,
      skipped: [],
      failed: [],
      cancelled: false,
      transferred: [{ from: openingRequest.sources[0], to: "/tmp/fithuner-open/one/report.pdf" }],
      errorKind: null,
      error: null,
      ...overrides,
    };
  }

  it("calls back with the finished copy and records no undo", async () => {
    const { store, onTransferFinished, refreshDirectory, notify } = setup();
    const onFinished = vi.fn();

    await store.getState().startTransfer(openingRequest, { forOpening: true, onFinished });
    store.getState().handleEvent({ type: "finished", finished: finishedOpening({}) });

    expect(onFinished).toHaveBeenCalledWith(expect.objectContaining({ transferredFiles: 1 }));
    expect(onTransferFinished).not.toHaveBeenCalled();
    expect(refreshDirectory).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(store.getState().transfers).toEqual([]);
  });

  it("stays silent about a successful copy, so no Copied message is shown", async () => {
    const { store, notify } = setup();

    await store.getState().startTransfer(openingRequest, { forOpening: true, onFinished: vi.fn() });
    store.getState().handleEvent({ type: "finished", finished: finishedOpening({}) });

    expect(notify).not.toHaveBeenCalledWith(expect.stringMatching(/Copied/), "info");
  });

  it("reports a cancelled copy without calling it a success, and the caller sees the cancel", async () => {
    const { store, notify } = setup();
    const onFinished = vi.fn();

    await store.getState().startTransfer(openingRequest, { forOpening: true, onFinished });
    store.getState().handleEvent({
      type: "finished",
      finished: finishedOpening({ cancelled: true, transferredFiles: 0, transferred: [] }),
    });

    expect(onFinished).toHaveBeenCalledWith(expect.objectContaining({ cancelled: true, transferred: [] }));
    expect(notify).not.toHaveBeenCalled();
  });

  it("shows the error of a failed copy and calls back so the caller opens nothing", async () => {
    const { store, notify } = setup();
    const onFinished = vi.fn();

    await store.getState().startTransfer(openingRequest, { forOpening: true, onFinished });
    store.getState().handleEvent({
      type: "finished",
      finished: finishedOpening({
        transferredFiles: 0,
        transferred: [],
        failed: [{ path: openingRequest.sources[0], message: "Permission denied", kind: "permissionDenied" }],
      }),
    });

    expect(notify).toHaveBeenCalledWith("The file could not be opened: Permission denied", "error");
    expect(onFinished).toHaveBeenCalledWith(expect.objectContaining({ failed: [expect.anything()] }));
  });

  it("marks the server disconnected when the copy loses its connection", async () => {
    const onNotConnected = vi.fn();
    const gateway: FileTransferGateway = {
      startTransfer: vi.fn().mockResolvedValue("t1"),
      cancelTransfer: vi.fn(),
      resolveConflict: vi.fn(),
      subscribeToTransfers: vi.fn(),
      subscribeToExternalDrags: vi.fn(),
    };
    const store = createFileTransferStore({
      gateway,
      refreshDirectory: vi.fn().mockResolvedValue(undefined),
      resolveDropTargetAt: () => null,
      currentDirectoryPath: () => null,
      notify: vi.fn(),
      onNotConnected,
    });

    await store.getState().startTransfer(openingRequest, { forOpening: true, onFinished: vi.fn() });
    store.getState().handleEvent({
      type: "finished",
      finished: finishedOpening({ transferredFiles: 0, transferred: [], errorKind: "notConnected", error: "Not connected" }),
    });

    expect(onNotConnected).toHaveBeenCalledWith("remote://abc/");
  });

  it("reports that nothing started when the transfer cannot be started", async () => {
    const { store, notify } = setup({ startTransfer: vi.fn().mockRejectedValue(new Error("boom")) });
    const onFinished = vi.fn();

    const started = await store.getState().startTransfer(openingRequest, { forOpening: true, onFinished });

    expect(started).toBe(false);
    expect(notify).toHaveBeenCalledWith("Could not start the transfer", "error");
    expect(onFinished).not.toHaveBeenCalled();
  });
});

describe("an external drag held over a tab", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setupTabs(folderOf: () => string = () => "/tab-folder") {
    const openTab = vi.fn();
    const store = createFileTransferStore({
      gateway: {
        startTransfer: vi.fn().mockResolvedValue("t1"),
        cancelTransfer: vi.fn().mockResolvedValue(undefined),
        resolveConflict: vi.fn().mockResolvedValue(undefined),
        subscribeToTransfers: vi.fn(),
        subscribeToExternalDrags: vi.fn(),
      },
      refreshDirectory: vi.fn().mockResolvedValue(undefined),
      resolveDropTargetAt: (x) => (x < 100 ? folderOf() : null),
      currentDirectoryPath: () => "/current",
      resolveTabIdAt: (x) => (x < 100 ? "tab-2" : null),
      openTab,
      notify: vi.fn(),
      now: () => 1000,
    });
    return { store, openTab };
  }

  it("opens the inactive tab after 600 ms", () => {
    const { store, openTab } = setupTabs();

    store.getState().handleExternalDrag({ type: "over", position: { x: 10, y: 10 } });
    vi.advanceTimersByTime(600);

    expect(openTab).toHaveBeenCalledWith("tab-2");
  });

  it("evaluates the target again after the tab opened, so the drop goes where the highlight shows", () => {
    let folder = "/tab-folder";
    const { store } = setupTabs(() => folder);
    store.getState().handleExternalDrag({ type: "over", position: { x: 10, y: 10 } });
    expect(store.getState().externalDropTarget).toBe("/tab-folder");

    folder = "/opened-folder";
    vi.advanceTimersByTime(601);

    expect(store.getState().externalDropTarget).toBe("/opened-folder");
  });

  it("does not open anything over an area that is blocked, or with no tab under the pointer", () => {
    const { store, openTab } = setupTabs();

    store.getState().handleExternalDrag({ type: "over", position: { x: 500, y: 10 } });
    vi.advanceTimersByTime(2000);

    expect(openTab).not.toHaveBeenCalled();
  });

  it("cancels the hover when the drag leaves the window or drops", () => {
    const { store, openTab } = setupTabs();

    store.getState().handleExternalDrag({ type: "over", position: { x: 10, y: 10 } });
    vi.advanceTimersByTime(300);
    store.getState().handleExternalDrag({ type: "leave" });
    vi.advanceTimersByTime(2000);

    store.getState().handleExternalDrag({ type: "over", position: { x: 10, y: 10 } });
    vi.advanceTimersByTime(300);
    store.getState().handleExternalDrag({ type: "drop", paths: ["/outside/a.txt"], position: { x: 10, y: 10 } });
    vi.advanceTimersByTime(2000);

    expect(openTab).not.toHaveBeenCalled();
  });
});
