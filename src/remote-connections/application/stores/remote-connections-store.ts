import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  ConnectOutcome,
  ConnectionDraft,
  ConnectionError,
  ConnectionProfile,
  ConnectionSummary,
  SecretKind,
} from "../../domain/entities/connection";
import { expandHome } from "../../../command-palette";
import { formatRemoteLocation } from "../../../shared/locations";
import type { RemoteConnectionsGateway } from "../ports/remote-connections-gateway";

export type ConnectionDialog =
  | { kind: "form"; connectionId: string | null }
  | { kind: "secret"; connectionId: string; secretKind: SecretKind; wasRejected: boolean }
  | { kind: "unknownServer"; connectionId: string; host: string; port: number; algorithm: string; fingerprint: string }
  | {
      kind: "serverChanged";
      connectionId: string;
      host: string;
      port: number;
      algorithm: string;
      fingerprint: string;
      recordedIn: "fithuner" | "system";
    }
  | { kind: "remove"; connectionId: string };

export interface ConnectOptions {
  /** The tab that asked. Defaults to the active tab. */
  sessionId?: string;
  /** The folder to open once connected. Defaults to the start location of the server. */
  folder?: string;
}

export interface RemoteConnectionsState {
  connections: ConnectionSummary[];
  connectingIds: string[];
  /** Where each server opened last, so a connected row can open its start folder again. */
  startLocations: Record<string, string>;
  dialog: ConnectionDialog | null;
  /** False until the first list of connections has arrived, so a restored tab is not judged too early. */
  isLoaded: boolean;
  load: () => Promise<void>;
  openNewConnection: () => void;
  openEditConnection: (connectionId: string) => void;
  saveConnection: (draft: ConnectionDraft, connectAfterSave: boolean) => Promise<void>;
  chooseKeyFile: () => Promise<KeyFileChoice>;
  requestRemove: (connectionId: string) => void;
  confirmRemove: () => Promise<void>;
  connect: (connectionId: string, options?: ConnectOptions) => Promise<void>;
  /** Opens the start folder of a connected server; connects first when the folder is not open anymore. */
  openStartFolder: (connectionId: string, options?: Pick<ConnectOptions, "sessionId">) => Promise<void>;
  submitSecret: (secret: string, remember: boolean) => Promise<void>;
  trustAndConnect: () => Promise<void>;
  /** Closes the open dialog. A connection attempt behind a password, identity or changed-server dialog is cancelled too. */
  closeDialog: () => void;
  /** Cancels the connection attempt in progress, whatever it is waiting for. */
  cancelConnecting: () => void;
  disconnect: (connectionId: string) => Promise<void>;
  forgetServerIdentity: (connectionId: string) => Promise<void>;
}

export type RemoteConnectionsStore = StoreApi<RemoteConnectionsState>;

/** The result of the native key file dialog. A failed choice carries the message to show under the field. */
export type KeyFileChoice =
  | { kind: "chosen"; path: string }
  | { kind: "cancelled" }
  | { kind: "failed"; message: string };

/** "disconnected" when the folder answered that its server is not connected. */
export type OpenLocationOutcome = "opened" | "disconnected" | "failed";

export interface RemoteConnectionsDependencies {
  gateway: RemoteConnectionsGateway;
  notify: (message: string, tone: "info" | "error") => void;
  tabs: {
    activeSessionId: () => string;
    /** Undefined when the tab has been closed. */
    locationOf: (sessionId: string) => string | null | undefined;
    openLocation: (sessionId: string, location: string) => Promise<OpenLocationOutcome>;
  };
  /** Called when a server stops being connected, so the tabs on it show as disconnected. */
  onConnectionClosed: (connectionId: string) => void;
  /** Called when a server opens, so the tabs that waited for it can load their folders. */
  onConnectionOpened: (connectionId: string) => void;
  /** The home folder, used to expand a key path typed with "~/". */
  homePath?: () => string | null;
}

export const KEYCHAIN_UNAVAILABLE_MESSAGE = "The system keychain is not available, so the password was not saved";

/** One connect attempt from the first call until it connects, fails or is cancelled. Holds the typed secret only for its own life. */
interface Attempt {
  id: number;
  connectionId: string;
  secret: string | null;
  remember: boolean;
  sessionId: string;
  startedFrom: string | null | undefined;
  folder: string | null;
}

function errorOf(failure: unknown): ConnectionError {
  if (typeof failure === "object" && failure !== null && "kind" in failure && "message" in failure) {
    return failure as ConnectionError;
  }
  return { kind: "unexpected", message: "Something went wrong while connecting" };
}

export function createRemoteConnectionsStore(deps: RemoteConnectionsDependencies): RemoteConnectionsStore {
  const { gateway, notify, tabs, onConnectionClosed, homePath = () => null } = deps;
  let attempt: Attempt | null = null;
  let nextAttemptId = 0;
  /** Counts every connect and cancel, so a request that is waiting for an older disconnect can tell it was overtaken. */
  let latestRequest = 0;

  return createStore<RemoteConnectionsState>((set, get) => {
    const connectedIds = () => get().connections.filter((connection) => connection.isConnected).map((c) => c.id);

    async function refresh() {
      const previouslyConnected = connectedIds();
      try {
        const connections = await gateway.listConnections();
        set({ connections, isLoaded: true });
      } catch (failure) {
        set({ isLoaded: true });
        notify(errorOf(failure).message, "error");
        return;
      }
      for (const connectionId of previouslyConnected) {
        if (!connectedIds().includes(connectionId)) onConnectionClosed(connectionId);
      }
    }

    function isCurrent(candidate: Attempt): boolean {
      return attempt === candidate;
    }

    function endAttempt(finished: Attempt) {
      finished.secret = null;
      set(({ connectingIds }) => ({ connectingIds: connectingIds.filter((id) => id !== finished.connectionId) }));
      if (attempt === finished) attempt = null;
    }

    function openOnConnect(connected: Attempt, startLocation: string) {
      const location = tabs.locationOf(connected.sessionId);
      if (location === undefined || location !== connected.startedFrom) return;
      void tabs.openLocation(connected.sessionId, connected.folder ?? startLocation);
    }

    function handleOutcome(current: Attempt, outcome: ConnectOutcome) {
      switch (outcome.status) {
        case "connected": {
          endAttempt(current);
          set(({ startLocations }) => ({
            dialog: null,
            startLocations: { ...startLocations, [current.connectionId]: outcome.startLocation },
          }));
          if (outcome.secretStorage === "unavailable") notify(KEYCHAIN_UNAVAILABLE_MESSAGE, "info");
          void refresh();
          openOnConnect(current, outcome.startLocation);
          onConnectionOpened(current.connectionId);
          return;
        }
        case "secretRequired":
          // The rejected secret must not stay in the attempt; the next answer needs a new one.
          current.secret = null;
          set({
            dialog: {
              kind: "secret",
              connectionId: current.connectionId,
              secretKind: outcome.secretKind,
              wasRejected: outcome.wasRejected,
            },
          });
          return;
        case "unknownServer":
          set({
            dialog: {
              kind: "unknownServer",
              connectionId: current.connectionId,
              host: outcome.host,
              port: outcome.port,
              algorithm: outcome.algorithm,
              fingerprint: outcome.fingerprint,
            },
          });
          return;
        case "serverChanged":
          endAttempt(current);
          set({
            dialog: {
              kind: "serverChanged",
              connectionId: current.connectionId,
              host: outcome.host,
              port: outcome.port,
              algorithm: outcome.algorithm,
              fingerprint: outcome.fingerprint,
              recordedIn: outcome.recordedIn,
            },
          });
          return;
      }
    }

    async function run(current: Attempt) {
      try {
        const outcome = await gateway.connect({
          connectionId: current.connectionId,
          secret: current.secret,
          remember: current.remember,
        });
        if (!isCurrent(current)) return;
        handleOutcome(current, outcome);
      } catch (failure) {
        if (!isCurrent(current)) return;
        endAttempt(current);
        set({ dialog: null });
        const error = errorOf(failure);
        if (error.kind !== "cancelled") notify(error.message, "error");
      }
    }

    /** Ends the attempt in progress and disconnects its server. Late answers of that attempt are ignored from now on. */
    function abandonAttempt(): Promise<void> | null {
      const abandoned = attempt;
      if (abandoned === null) return null;
      endAttempt(abandoned);
      return gateway
        .disconnect(abandoned.connectionId)
        .catch((failure: unknown) => notify(errorOf(failure).message, "error"));
    }

    function cancelAttempt() {
      latestRequest++;
      abandonAttempt();
      set({ dialog: null });
    }

    function onConnectionOpened(connectionId: string) {
      deps.onConnectionOpened(connectionId);
    }

    return {
      connections: [],
      connectingIds: [],
      startLocations: {},
      dialog: null,

      isLoaded: false,

      load: refresh,

      openNewConnection: () => set({ dialog: { kind: "form", connectionId: null } }),

      openEditConnection: (connectionId) => set({ dialog: { kind: "form", connectionId } }),

      chooseKeyFile: async () => {
        try {
          const path = await gateway.pickPrivateKeyFile();
          return path === null ? { kind: "cancelled" } : { kind: "chosen", path };
        } catch (failure) {
          return { kind: "failed", message: errorOf(failure).message };
        }
      },

      saveConnection: async (draft, connectAfterSave) => {
        const savedDraft: ConnectionDraft = {
          ...draft,
          privateKeyPath: draft.privateKeyPath === null ? null : expandHome(draft.privateKeyPath, homePath()),
        };
        let saved: ConnectionProfile;
        try {
          saved = await gateway.saveConnection(savedDraft);
        } catch (failure) {
          notify(errorOf(failure).message, "error");
          return;
        }
        set({ dialog: null });
        await refresh();
        if (connectAfterSave) await get().connect(saved.id);
      },

      requestRemove: (connectionId) => set({ dialog: { kind: "remove", connectionId } }),

      confirmRemove: async () => {
        const dialog = get().dialog;
        if (dialog?.kind !== "remove") return;
        try {
          await gateway.removeConnection(dialog.connectionId);
        } catch (failure) {
          notify(errorOf(failure).message, "error");
          return;
        }
        set({ dialog: null });
        onConnectionClosed(dialog.connectionId);
        await refresh();
      },

      connect: async (connectionId, options = {}) => {
        const request = ++latestRequest;
        const disconnecting = abandonAttempt();
        if (disconnecting !== null) {
          set({ dialog: null });
          await disconnecting;
          if (request !== latestRequest) return;
        }
        const sessionId = options.sessionId ?? tabs.activeSessionId();
        const started: Attempt = {
          id: ++nextAttemptId,
          connectionId,
          secret: null,
          remember: false,
          sessionId,
          startedFrom: tabs.locationOf(sessionId),
          folder: options.folder ?? null,
        };
        attempt = started;
        set(({ connectingIds }) => ({ connectingIds: [...connectingIds, connectionId] }));
        await run(started);
      },

      submitSecret: async (secret, remember) => {
        const current = attempt;
        if (current === null || get().dialog?.kind !== "secret") return;
        current.secret = secret;
        current.remember = remember;
        set({ dialog: null });
        await run(current);
      },

      trustAndConnect: async () => {
        const dialog = get().dialog;
        const current = attempt;
        if (current === null || dialog?.kind !== "unknownServer") return;
        try {
          await gateway.trustServer(dialog.connectionId, dialog.fingerprint);
        } catch (failure) {
          notify(errorOf(failure).message, "error");
          cancelAttempt();
          return;
        }
        if (!isCurrent(current)) return;
        set({ dialog: null });
        await run(current);
      },

      openStartFolder: async (connectionId, options = {}) => {
        const sessionId = options.sessionId ?? tabs.activeSessionId();
        const connection = get().connections.find((candidate) => candidate.id === connectionId);
        const location =
          get().startLocations[connectionId] ??
          (connection?.startFolder ? formatRemoteLocation(connectionId, connection.startFolder.split("/").filter(Boolean)) : null);
        if (location === null) {
          await get().connect(connectionId, { sessionId });
          return;
        }
        const outcome = await tabs.openLocation(sessionId, location);
        if (outcome === "disconnected") await get().connect(connectionId, { sessionId });
      },

      closeDialog: () => {
        const kind = get().dialog?.kind;
        if (kind === "secret" || kind === "unknownServer" || kind === "serverChanged") cancelAttempt();
        set({ dialog: null });
      },

      cancelConnecting: cancelAttempt,

      disconnect: async (connectionId) => {
        try {
          await gateway.disconnect(connectionId);
        } catch (failure) {
          notify(errorOf(failure).message, "error");
          return;
        }
        set(({ connections }) => ({
          connections: connections.map((connection) =>
            connection.id === connectionId ? { ...connection, isConnected: false } : connection,
          ),
        }));
        onConnectionClosed(connectionId);
        await refresh();
      },

      forgetServerIdentity: async (connectionId) => {
        try {
          await gateway.forgetServerIdentity(connectionId);
        } catch (failure) {
          notify(errorOf(failure).message, "error");
          return;
        }
        notify("Server identity forgotten", "info");
      },
    };
  });
}
