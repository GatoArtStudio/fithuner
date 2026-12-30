import { vi } from "vitest";
import type { ConnectOutcome, ConnectionSummary } from "../../domain/entities/connection";
import { createRemoteConnectionsStore } from "../../application/stores/remote-connections-store";
import type { RemoteConnectionsGateway } from "../../application/ports/remote-connections-gateway";

export const WEB_CONNECTION: ConnectionSummary = {
  id: "abc",
  name: "Web",
  host: "web.example",
  port: 22,
  username: "ana",
  startFolder: "/var/www",
  authMethod: "password",
  privateKeyPath: null,
  isConnected: false,
};

export function gatewayWith(overrides: Partial<RemoteConnectionsGateway> = {}): RemoteConnectionsGateway {
  return {
    listConnections: vi.fn(async () => [WEB_CONNECTION]),
    saveConnection: vi.fn(async (draft) => ({ ...draft, id: draft.id ?? "new" })),
    removeConnection: vi.fn(async () => undefined),
    connect: vi.fn(
      async () => ({ status: "connected", startLocation: "remote://abc/var/www", secretStorage: "notRequested" }) as ConnectOutcome,
    ),
    trustServer: vi.fn(async () => undefined),
    forgetServerIdentity: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    pickPrivateKeyFile: vi.fn(async () => null),
    ...overrides,
  };
}

export async function storeWith(gateway: RemoteConnectionsGateway, tabLocation: string | null = "/home/ana") {
  const notify = vi.fn();
  const openLocation = vi.fn(async () => "opened" as const);
  const store = createRemoteConnectionsStore({
    gateway,
    notify,
    tabs: {
      activeSessionId: () => "tab1",
      locationOf: (sessionId) => (sessionId === "tab1" ? tabLocation : undefined),
      openLocation,
    },
    onConnectionClosed: vi.fn(),
    onConnectionOpened: vi.fn(),
  });
  await store.getState().load();
  return { store, notify, openLocation };
}
