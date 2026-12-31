import type {
  ConnectOutcome,
  ConnectionDraft,
  ConnectionProfile,
  ConnectionSummary,
} from "../../domain/entities/connection";

export interface ConnectRequest {
  connectionId: string;
  /** Null on the first attempt; the password or passphrase once the dialog has asked for it. */
  secret: string | null;
  remember: boolean;
}

export interface RemoteConnectionsGateway {
  listConnections(): Promise<ConnectionSummary[]>;
  saveConnection(draft: ConnectionDraft): Promise<ConnectionProfile>;
  removeConnection(connectionId: string): Promise<void>;
  connect(request: ConnectRequest): Promise<ConnectOutcome>;
  trustServer(connectionId: string, fingerprint: string): Promise<void>;
  forgetServerIdentity(connectionId: string): Promise<void>;
  disconnect(connectionId: string): Promise<void>;
  /** The private key the user picked with the native dialog, or null when the dialog was cancelled. Only the path travels. */
  pickPrivateKeyFile(): Promise<string | null>;
}
