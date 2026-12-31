export type LocationStyle = "posix" | "windows" | "remote";

export interface RemoteLocation {
  connectionId: string;
  segments: string[];
}

const REMOTE_LOCATION_PATTERN = /^remote:\/\/([A-Za-z0-9_-]+)(?:\/(.*))?$/;
const WINDOWS_LOCATION_PATTERN = /^(?:[A-Za-z]:[\\/]|\\\\)/;

export function parseRemoteLocation(location: string): RemoteLocation | null {
  const match = REMOTE_LOCATION_PATTERN.exec(location);
  if (match === null) return null;

  const [, connectionId, path = ""] = match;
  return { connectionId, segments: path.split("/").filter(Boolean) };
}

export function formatRemoteLocation(connectionId: string, segments: string[]): string {
  return `remote://${connectionId}/${segments.join("/")}`;
}

export function locationStyleOf(location: string): LocationStyle {
  if (parseRemoteLocation(location) !== null) return "remote";
  return WINDOWS_LOCATION_PATTERN.test(location) ? "windows" : "posix";
}

/** Backslash only when the text uses backslashes and no forward slash; remote locations always use "/". */
export function separatorOf(location: string): string {
  return location.includes("\\") && !location.includes("/") ? "\\" : "/";
}

export function isRemoteLocation(location: string): boolean {
  return locationStyleOf(location) === "remote";
}

export function isRemoteLocationOrNull(location: string | null): boolean {
  return location !== null && isRemoteLocation(location);
}

/** The path on the server as a person types it, such as "/var/www" for "remote://abc/var/www". */
export function serverPathOf(location: string): string | null {
  const remote = parseRemoteLocation(location);
  if (remote === null) return null;
  return `/${remote.segments.join("/")}`;
}

export function connectionIdOf(location: string): string | null {
  return parseRemoteLocation(location)?.connectionId ?? null;
}
