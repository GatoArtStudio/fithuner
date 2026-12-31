import { connectionIdOf, serverPathOf } from "./location-style";
import { nameOf } from "./location-parts";

export type ConnectionNameOf = (connectionId: string) => string;

const REMOTE_LOCATION_IN_TEXT_PATTERN = /remote:\/\/([A-Za-z0-9_-]+)(\/[^\s"'<>]*)?/g;
const ROOT_PATH = "/";

/** How a person reads a location: "Prod/var/www" for a server folder, the plain name for a local one. */
export function describeLocation(location: string, connectionNameOf: ConnectionNameOf): string {
  const connectionId = connectionIdOf(location);
  if (connectionId === null) return nameOf(location);
  return `${connectionNameOf(connectionId)}${serverPathOf(location) ?? ROOT_PATH}`;
}

/** The full path as a person reads it: "Production/var/www" for a server folder, the path itself otherwise. */
export function describePath(location: string, connectionNameOf: ConnectionNameOf): string {
  const connectionId = connectionIdOf(location);
  if (connectionId === null) return location;
  return `${connectionNameOf(connectionId)}${serverPathOf(location) ?? ROOT_PATH}`;
}

/** Replaces every internal `remote://<id>/path` in a text, such as an error message, with "<name>/path". */
export function describeLocationsIn(text: string, connectionNameOf: ConnectionNameOf): string {
  return text.replace(REMOTE_LOCATION_IN_TEXT_PATTERN, (_match, connectionId: string, path?: string) => {
    return `${connectionNameOf(connectionId)}${path ?? ROOT_PATH}`;
  });
}
