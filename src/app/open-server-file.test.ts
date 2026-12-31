import { describe, expect, it, vi } from "vitest";
import type { TransferFinished, TransferRequest } from "../file-transfer";
import { PROGRAM_REFUSAL_MESSAGE } from "../file-operations";
import { createServerFileOpener, isWindowsUserAgent } from "./open-server-file";

const SERVER_DOCUMENT = "remote://abc/var/www/report.pdf";
const OPENING_FOLDER = "/tmp/fithuner-open/0f1e";
const COPY_PATH = `${OPENING_FOLDER}/report.pdf`;

function finishedWith(overrides: Partial<TransferFinished>): TransferFinished {
  return {
    transferId: "t1",
    transferredFiles: 1,
    skipped: [],
    failed: [],
    cancelled: false,
    transferred: [{ from: SERVER_DOCUMENT, to: COPY_PATH }],
    errorKind: null,
    error: null,
    ...overrides,
  };
}

/** A transfer that has started and waits for `finish` to be called by the test. */
function setup() {
  let finishLatest: ((result: TransferFinished) => void) | null = null;
  const requests: TransferRequest[] = [];
  const startTransfer = vi.fn(async (request: TransferRequest, options: { onFinished: (result: TransferFinished) => void }) => {
    requests.push(request);
    finishLatest = options.onFinished;
    return true;
  });
  const gateway = {
    prepareOpeningFolder: vi.fn(async () => OPENING_FOLDER),
    openDownloadedCopy: vi.fn(async () => undefined),
  };
  const notify = vi.fn();
  const onNotConnected = vi.fn();
  const open = createServerFileOpener({ gateway, openingRunsScripts: false, startTransfer, notify, onNotConnected });
  return {
    open,
    gateway,
    startTransfer,
    requests,
    notify,
    onNotConnected,
    finish: (result: TransferFinished) => finishLatest?.(result),
  };
}

describe("opening a server file", () => {
  it("refuses a program before anything is downloaded", async () => {
    const { open, gateway, startTransfer, notify } = setup();

    await open("remote://abc/var/www/setup.exe");

    expect(gateway.prepareOpeningFolder).not.toHaveBeenCalled();
    expect(startTransfer).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(PROGRAM_REFUSAL_MESSAGE, "error");
  });

  it("refuses a script on Windows only, where opening it would run it", async () => {
    const { gateway, startTransfer, notify } = setup();
    const onWindows = createServerFileOpener({
      gateway,
      openingRunsScripts: true,
      startTransfer,
      notify,
      onNotConnected: vi.fn(),
    });

    await onWindows("remote://abc/var/www/deploy.ps1");
    expect(notify).toHaveBeenCalledWith(PROGRAM_REFUSAL_MESSAGE, "error");
    expect(startTransfer).not.toHaveBeenCalled();
  });

  it("allows a PHP file and a script on Linux, where it opens in an editor", async () => {
    const { open, startTransfer } = setup();

    await open("remote://abc/var/www/index.php");
    await open("remote://abc/var/www/deploy.sh");

    expect(startTransfer).toHaveBeenCalledTimes(2);
  });

  it("downloads the file into a new opening folder as a copy that is not recorded", async () => {
    const { open, startTransfer, requests } = setup();

    await open(SERVER_DOCUMENT);

    expect(requests).toEqual([{ sources: [SERVER_DOCUMENT], destinationDirectory: OPENING_FOLDER, mode: "copy" }]);
    expect(startTransfer).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ forOpening: true }));
  });

  it("opens the copy once the download has finished, and says that changes are not uploaded", async () => {
    const { open, finish, gateway, notify } = setup();
    await open(SERVER_DOCUMENT);

    finish(finishedWith({}));

    await vi.waitFor(() => expect(gateway.openDownloadedCopy).toHaveBeenCalledWith(COPY_PATH));
    expect(notify).toHaveBeenCalledWith(
      "Opened a copy of report.pdf. Changes are not uploaded to the server",
      "info",
    );
  });

  it("opens nothing when the download is cancelled", async () => {
    const { open, finish, gateway, notify } = setup();
    await open(SERVER_DOCUMENT);

    finish(finishedWith({ cancelled: true, transferredFiles: 0, transferred: [] }));

    await Promise.resolve();
    expect(gateway.openDownloadedCopy).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("opens nothing when a file fails, even one that was copied", async () => {
    const { open, finish, gateway } = setup();
    await open(SERVER_DOCUMENT);

    finish(
      finishedWith({
        transferredFiles: 1,
        failed: [{ path: SERVER_DOCUMENT, message: "The connection was reset", kind: "unexpected" }],
      }),
    );

    await Promise.resolve();
    expect(gateway.openDownloadedCopy).not.toHaveBeenCalled();
  });

  it("opens nothing when the transfer ends with an error, and leaves the message to the transfer", async () => {
    const { open, finish, gateway, notify } = setup();
    await open(SERVER_DOCUMENT);

    finish(finishedWith({ transferredFiles: 0, transferred: [], errorKind: "permissionDenied", error: "Permission denied" }));

    await Promise.resolve();
    expect(gateway.openDownloadedCopy).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("downloads a file only once at a time, and again after the first download ends", async () => {
    const { open, finish, startTransfer } = setup();

    await open(SERVER_DOCUMENT);
    await open(SERVER_DOCUMENT);
    expect(startTransfer).toHaveBeenCalledTimes(1);

    finish(finishedWith({}));
    await open(SERVER_DOCUMENT);
    expect(startTransfer).toHaveBeenCalledTimes(2);
  });

  it("frees the file when the transfer could not start", async () => {
    const { open, startTransfer } = setup();
    startTransfer.mockResolvedValueOnce(false);

    await open(SERVER_DOCUMENT);
    await open(SERVER_DOCUMENT);

    expect(startTransfer).toHaveBeenCalledTimes(2);
  });

  it("marks the server disconnected when it is not connected, and opens nothing", async () => {
    const { open, gateway, onNotConnected, notify } = setup();
    gateway.prepareOpeningFolder.mockRejectedValueOnce({ kind: "notConnected", message: "Not connected" });

    await open(SERVER_DOCUMENT);

    expect(onNotConnected).toHaveBeenCalledWith(SERVER_DOCUMENT);
    expect(notify).toHaveBeenCalledWith("Not connected", "error");
  });

  it("shows the error when the copy cannot be opened", async () => {
    const { open, finish, gateway, notify } = setup();
    gateway.openDownloadedCopy.mockRejectedValueOnce({ kind: "unsupported", message: "Programs from a server are not opened." });
    await open(SERVER_DOCUMENT);

    finish(finishedWith({}));

    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith("Programs from a server are not opened.", "error"),
    );
  });
});

describe("isWindowsUserAgent", () => {
  it("recognises Windows only", () => {
    expect(isWindowsUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(true);
    expect(isWindowsUserAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15")).toBe(false);
  });
});
