import { isProgramFile, PROGRAM_REFUSAL_MESSAGE } from "../file-operations";
import type { FileOperationsGateway } from "../file-operations";
import type { OpeningCopyOptions, TransferFinished, TransferRequest } from "../file-transfer";
import { nameOf } from "../shared/locations";

const NOT_UPLOADED_NOTICE = "Changes are not uploaded to the server";

export interface ServerFileOpenerDependencies {
  gateway: Pick<FileOperationsGateway, "prepareOpeningFolder" | "openDownloadedCopy">;
  /** True on Windows, where opening a script runs it. */
  openingRunsScripts: boolean;
  startTransfer: (request: TransferRequest, options: OpeningCopyOptions) => Promise<boolean>;
  notify: (message: string, tone: "info" | "error") => void;
  onNotConnected: (path: string) => void;
}

interface FailureLike {
  kind?: unknown;
  message?: unknown;
}

function messageOf(failure: unknown): string {
  if (typeof failure === "object" && failure !== null && "message" in failure) {
    return String((failure as FailureLike).message);
  }
  return "The file could not be opened";
}

function isNotConnected(failure: unknown): boolean {
  return typeof failure === "object" && failure !== null && (failure as FailureLike).kind === "notConnected";
}

/** Only a copy that finished in full opens: one file, no failure, not cancelled. */
function completedCopyPath(result: TransferFinished): string | null {
  if (result.cancelled || result.error !== null || result.failed.length > 0) return null;
  const [copy, ...others] = result.transferred;
  if (copy === undefined || others.length > 0) return null;
  return copy.to;
}

/** The platform check the opener uses, made from the user agent the way the preview checks WebKitGTK. */
export function isWindowsUserAgent(userAgent: string): boolean {
  return userAgent.includes("Windows");
}

/**
 * Opens a file on a server: the file is copied to a private folder and that copy is opened.
 * Changes made in the copy never reach the server. Only one copy of a given file runs at a time.
 */
export function createServerFileOpener({
  gateway,
  openingRunsScripts,
  startTransfer,
  notify,
  onNotConnected,
}: ServerFileOpenerDependencies) {
  const copiesInProgress = new Set<string>();

  async function openCopy(path: string, result: TransferFinished) {
    const copyPath = completedCopyPath(result);
    if (copyPath === null) return;
    try {
      await gateway.openDownloadedCopy(copyPath);
      notify(`Opened a copy of ${nameOf(path)}. ${NOT_UPLOADED_NOTICE}`, "info");
    } catch (failure) {
      notify(messageOf(failure), "error");
    }
  }

  return async function openServerFile(path: string): Promise<void> {
    const name = nameOf(path);
    if (isProgramFile(name, openingRunsScripts)) {
      notify(PROGRAM_REFUSAL_MESSAGE, "error");
      return;
    }
    if (copiesInProgress.has(path)) return;
    copiesInProgress.add(path);
    const release = () => copiesInProgress.delete(path);

    try {
      const openingFolder = await gateway.prepareOpeningFolder();
      const started = await startTransfer(
        { sources: [path], destinationDirectory: openingFolder, mode: "copy" },
        {
          forOpening: true,
          onFinished: (result) => {
            release();
            void openCopy(path, result);
          },
        },
      );
      if (!started) release();
    } catch (failure) {
      release();
      if (isNotConnected(failure)) onNotConnected(path);
      notify(messageOf(failure), "error");
    }
  };
}
