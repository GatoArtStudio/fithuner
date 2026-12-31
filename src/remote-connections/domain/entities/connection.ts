export type AuthMethod = "password" | "key" | "agent";

export interface ConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  startFolder: string | null;
  authMethod: AuthMethod;
  privateKeyPath: string | null;
}

export interface ConnectionSummary extends ConnectionProfile {
  isConnected: boolean;
}

/** What the save command takes: a new connection has no id yet. */
export type ConnectionDraft = Omit<ConnectionProfile, "id"> & { id: string | null };

export type SecretKind = "password" | "passphrase";

export type SecretStorage = "notRequested" | "saved" | "unavailable";

export type ConnectOutcome =
  | { status: "connected"; startLocation: string; secretStorage: SecretStorage }
  | { status: "secretRequired"; secretKind: SecretKind; wasRejected: boolean }
  | { status: "unknownServer"; host: string; port: number; algorithm: string; fingerprint: string }
  | {
      status: "serverChanged";
      host: string;
      port: number;
      algorithm: string;
      fingerprint: string;
      recordedIn: "fithuner" | "system";
    };

export type ConnectionErrorKind =
  | "notFound"
  | "invalidProfile"
  | "unreachable"
  | "timedOut"
  | "authenticationFailed"
  | "keyUnreadable"
  | "agentUnavailable"
  | "cancelled"
  | "storage"
  | "unexpected";

export interface ConnectionError {
  kind: ConnectionErrorKind;
  message: string;
}
