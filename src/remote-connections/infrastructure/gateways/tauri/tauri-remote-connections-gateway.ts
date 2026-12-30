import { invoke } from "@tauri-apps/api/core";
import type { RemoteConnectionsGateway } from "../../../application/ports/remote-connections-gateway";
import type {
  ConnectOutcome,
  ConnectionDraft,
  ConnectionProfile,
  ConnectionSummary,
} from "../../../domain/entities/connection";

export const tauriRemoteConnectionsGateway: RemoteConnectionsGateway = {
  // Read defensively: a missing or broken answer means no saved connections, never a crash.
  listConnections: async () => {
    const connections = await invoke<unknown>("list_connections");
    return Array.isArray(connections) ? (connections as ConnectionSummary[]) : [];
  },
  saveConnection: (draft: ConnectionDraft) => invoke<ConnectionProfile>("save_connection", { connection: draft }),
  removeConnection: (connectionId) => invoke<void>("remove_connection", { connectionId }),
  connect: (request) => invoke<ConnectOutcome>("connect_to_server", { ...request }),
  trustServer: (connectionId, fingerprint) => invoke<void>("trust_server", { connectionId, fingerprint }),
  forgetServerIdentity: (connectionId) => invoke<void>("forget_server_identity", { connectionId }),
  disconnect: (connectionId) => invoke<void>("disconnect_from_server", { connectionId }),
  pickPrivateKeyFile: () => invoke<string | null>("pick_private_key_file"),
};
