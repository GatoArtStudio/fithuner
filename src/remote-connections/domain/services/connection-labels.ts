import type { ConnectionSummary } from "../entities/connection";

const UNKNOWN_CONNECTION_NAME = "Unknown server";

/** Shown in the sidebar and in the tabs. The connection may have been removed, or the list may still be loading. */
export function connectionNameOf(connections: ConnectionSummary[], connectionId: string): string {
  return connections.find((connection) => connection.id === connectionId)?.name ?? UNKNOWN_CONNECTION_NAME;
}

export function serverAddressOf(connection: { host: string; port: number }): string {
  return connection.port === 22 ? connection.host : `${connection.host}:${connection.port}`;
}
