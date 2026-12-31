import { expandHome } from "../command-palette";
import type { DirectoryBrowsingStore, DirectoryError, DirectoryGateway } from "../directory-browsing";
import {
  findEntryByName,
  nameOfPath,
  normalizeAbsolutePath,
  pathStyleOf,
  unwrapTypedPath,
  type NavigationStore,
  type PathStyle,
  type PathSubmitOutcome,
} from "../navigation";
import { formatRemoteLocation, parentOf } from "../shared/locations";

export interface GoToTypedPathDependencies {
  directoryGateway: DirectoryGateway;
  navigationStore: NavigationStore;
  directoryBrowsingStore: DirectoryBrowsingStore;
  closeSearch: () => void;
  homePath: string | null;
  /** The server the tab shows, if any. A typed path then means a path on that server. */
  connectionId?: string | null;
  /** False once the edit was cancelled or replaced, so a late answer must not navigate. */
  isCurrent: () => boolean;
}

const STALE: PathSubmitOutcome = { kind: "stale" };
const SERVER_PATH_MESSAGE = "Type a full path on the server, such as /var/www";
const NOT_FOUND_MESSAGE = "This folder does not exist";
const COULD_NOT_OPEN_MESSAGE = "Could not open this folder";
const UNEXPECTED_MESSAGE = "Something went wrong while reading the folder";

function notAbsoluteMessage(style: PathStyle): string {
  return style === "windows"
    ? "Type a full path, such as C:\\Users or ~\\Documents"
    : "Type a full path, such as /home or ~/Documents";
}

function directoryErrorOf(failure: unknown): DirectoryError {
  if (typeof failure === "object" && failure !== null && "kind" in failure && "message" in failure) {
    return failure as DirectoryError;
  }
  return { kind: "unexpected", message: UNEXPECTED_MESSAGE };
}

function messageOf(error: DirectoryError): string {
  return error.kind === "notFound" ? NOT_FOUND_MESSAGE : error.message;
}

/**
 * Checks a typed path before navigating, so a wrong path never replaces the folder on screen.
 * A file opens its parent folder with the file selected.
 */
export async function goToTypedPath(text: string, deps: GoToTypedPathDependencies): Promise<PathSubmitOutcome> {
  const unwrapped = unwrapTypedPath(text);
  if (unwrapped === "") return { kind: "dismissed" };

  const connectionId = deps.connectionId ?? null;
  const target = connectionId === null ? resolveLocalPath(unwrapped, deps.homePath) : resolveServerPath(unwrapped, connectionId);
  if (target === null) {
    const message = connectionId === null ? notAbsoluteMessage(localStyle(unwrapped, deps.homePath)) : SERVER_PATH_MESSAGE;
    return { kind: "failed", message };
  }
  const { path, style } = target;

  try {
    await deps.directoryGateway.listDirectory(path);
  } catch (failure) {
    if (!deps.isCurrent()) return STALE;
    const error = directoryErrorOf(failure);
    if (error.kind === "notADirectory") return openParentWithFileSelected(path, style, deps);
    return { kind: "failed", message: messageOf(error) };
  }

  if (!deps.isCurrent()) return STALE;
  return openFolder(path, deps);
}

interface ResolvedPath {
  path: string;
  style: PathStyle;
}

function localStyle(text: string, homePath: string | null): PathStyle {
  return pathStyleOf(expandHome(text, homePath), homePath);
}

function resolveLocalPath(text: string, homePath: string | null): ResolvedPath | null {
  const expanded = expandHome(text, homePath);
  const style = pathStyleOf(expanded, homePath);
  const path = normalizeAbsolutePath(expanded, style);
  return path === null ? null : { path, style };
}

/** A server path is always posix: "~" and relative paths are not accepted, and a backslash is a normal character. */
function resolveServerPath(text: string, connectionId: string): ResolvedPath | null {
  const path = normalizeAbsolutePath(text, "posix");
  if (path === null) return null;
  const segments = path.split("/").filter(Boolean);
  return { path: formatRemoteLocation(connectionId, segments), style: "posix" };
}

async function openFolder(path: string, deps: GoToTypedPathDependencies): Promise<PathSubmitOutcome> {
  await deps.navigationStore.getState().navigateTo(path);

  const { error, listing } = deps.directoryBrowsingStore.getState();
  if (error) return { kind: "failed", message: messageOf(error) };
  if (listing === null) return { kind: "failed", message: COULD_NOT_OPEN_MESSAGE };
  // Another navigation started meanwhile and won.
  if (listing.path !== path) return STALE;

  deps.closeSearch();
  return { kind: "opened" };
}

async function openParentWithFileSelected(
  filePath: string,
  style: PathStyle,
  deps: GoToTypedPathDependencies,
): Promise<PathSubmitOutcome> {
  const parentPath = parentOf(filePath);
  if (parentPath === null) return { kind: "failed", message: COULD_NOT_OPEN_MESSAGE };

  const outcome = await openFolder(parentPath, deps);
  if (outcome.kind !== "opened") return outcome;

  const directory = deps.directoryBrowsingStore.getState();
  const entry = directory.listing && findEntryByName(directory.listing.entries, nameOfPath(filePath, style), style);
  if (entry) directory.selectOnly(entry.path);
  return outcome;
}
