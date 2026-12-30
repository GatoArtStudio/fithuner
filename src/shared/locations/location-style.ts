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
