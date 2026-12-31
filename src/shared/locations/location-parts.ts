import { formatRemoteLocation, locationStyleOf, parseRemoteLocation, type RemoteLocation } from "./location-style";

const SEPARATORS_PATTERN = /[\\/]/;
const TRAILING_SEPARATORS_PATTERN = /[\\/]+$/;
const WINDOWS_DRIVE_ROOT_PATTERN = /^[A-Z]:\\$/;
const WINDOWS_UNC_ROOT_PATTERN = /^\\\\[^\\]+\\[^\\]+\\$/;

/** The last name of a location: "notes.txt" for "/home/notes.txt", the connection id for a remote root. */
export function nameOf(location: string): string {
  const remote = parseRemoteLocation(location);
  if (remote !== null) return lastRemoteName(remote);
  return location.split(SEPARATORS_PATTERN).filter(Boolean).pop() ?? location;
}

function lastRemoteName({ connectionId, segments }: RemoteLocation): string {
  return segments.length > 0 ? segments[segments.length - 1] : connectionId;
}

/** The folder that contains a location, or null for a root. */
export function parentOf(location: string): string | null {
  const remote = parseRemoteLocation(location);
  if (remote !== null) return parentOfRemote(remote);
  return locationStyleOf(location) === "windows" ? parentOfWindowsPath(location) : parentOfPosixPath(location);
}

function parentOfRemote({ connectionId, segments }: RemoteLocation): string | null {
  if (segments.length === 0) return null;
  return formatRemoteLocation(connectionId, segments.slice(0, -1));
}

function parentOfPosixPath(path: string): string | null {
  const separatorIndex = path.lastIndexOf("/");
  if (separatorIndex < 0 || path === "/") return null;
  return separatorIndex === 0 ? "/" : path.slice(0, separatorIndex);
}

function parentOfWindowsPath(path: string): string | null {
  if (isWindowsRoot(path)) return null;
  const separatorIndex = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  if (separatorIndex < 0) return null;

  const withSeparator = path.slice(0, separatorIndex + 1);
  if (isWindowsRoot(withSeparator)) return withSeparator;
  return path.slice(0, separatorIndex);
}

function isWindowsRoot(path: string): boolean {
  return WINDOWS_DRIVE_ROOT_PATTERN.test(path) || WINDOWS_UNC_ROOT_PATTERN.test(path);
}

/** The distinct folders that contain the given locations, in the order they first appear. */
export function parentFoldersOf(locations: string[]): string[] {
  const folders = new Set<string>();
  for (const location of locations) {
    const parent = parentOf(location);
    if (parent !== null) folders.add(trimTrailingSeparator(parent));
  }
  return [...folders];
}

/** The location and all its parents, from the root down to the location itself. */
export function ancestorsOf(location: string): string[] {
  const ancestors: string[] = [];
  let current: string | null = trimTrailingSeparator(location);
  while (current !== null) {
    ancestors.unshift(current);
    current = parentOf(current);
  }
  return ancestors;
}

/** Removes trailing separators so two spellings of one folder compare equal. A root keeps its separator. */
export function trimTrailingSeparator(location: string): string {
  const remote = parseRemoteLocation(location);
  if (remote !== null) return formatRemoteLocation(remote.connectionId, remote.segments);
  if (parentOf(location) === null) return location;
  return location.replace(TRAILING_SEPARATORS_PATTERN, "");
}
