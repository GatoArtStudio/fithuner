import { describe, expect, it, vi } from "vitest";
import type { ConnectOutcome, ConnectionProfile, ConnectionSummary } from "../../domain/entities/connection";
import type { RemoteConnectionsGateway } from "../ports/remote-connections-gateway";
import { createRemoteConnectionsStore, KEYCHAIN_UNAVAILABLE_MESSAGE } from "./remote-connections-store";

const PROFILE: ConnectionSummary = {
  id: "abc",
  name: "Web",
  host: "web.example",
  port: 22,
  username: "ana",
  startFolder: null,
  authMethod: "password",
  privateKeyPath: null,
  isConnected: false,
};

const WEB: ConnectionSummary = { ...PROFILE, startFolder: "/var/www" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function fakeGateway(overrides: Partial<RemoteConnectionsGateway> = {}): RemoteConnectionsGateway {
  return {
    listConnections: vi.fn(async () => [PROFILE]),
    saveConnection: vi.fn(async (draft) => ({ ...draft, id: draft.id ?? "new" }) as ConnectionProfile),
    removeConnection: vi.fn(async () => undefined),
    connect: vi.fn(async () => ({ status: "connected", startLocation: "remote://abc/home/ana", secretStorage: "notRequested" }) as ConnectOutcome),
    trustServer: vi.fn(async () => undefined),
    forgetServerIdentity: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    pickPrivateKeyFile: vi.fn(async () => null),
    ...overrides,
  };
}

interface Harness {
  gateway: RemoteConnectionsGateway;
  notify: ReturnType<typeof vi.fn>;
  openLocation: ReturnType<typeof vi.fn>;
  locations: Record<string, string | null>;
  closed: string[];
  opened: string[];
  store: ReturnType<typeof createRemoteConnectionsStore>;
}

function harness(gateway: RemoteConnectionsGateway = fakeGateway()): Harness {
  const notify = vi.fn();
  const openLocation = vi.fn(async () => "opened" as const);
  const locations: Record<string, string | null> = { tab1: "/home/ana" };
  const closed: string[] = [];
  const opened: string[] = [];
  const store = createRemoteConnectionsStore({
    gateway,
    notify,
    tabs: {
      activeSessionId: () => "tab1",
      locationOf: (sessionId) => (sessionId in locations ? locations[sessionId] : undefined),
      openLocation,
    },
    onConnectionClosed: (connectionId) => closed.push(connectionId),
    onConnectionOpened: (connectionId) => opened.push(connectionId),
  });
  return { gateway, notify, openLocation, locations, closed, opened, store };
}

async function loaded(gateway?: RemoteConnectionsGateway) {
  const context = harness(gateway);
  await context.store.getState().load();
  return context;
}

describe("connect outcomes", () => {
  it("opens the start location in the tab that asked when connected", async () => {
    const { store, openLocation, notify } = await loaded();

    await store.getState().connect("abc");

    expect(openLocation).toHaveBeenCalledWith("tab1", "remote://abc/home/ana");
    expect(store.getState().dialog).toBeNull();
    expect(store.getState().connectingIds).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("opens the requested folder instead of the start location", async () => {
    const { store, openLocation } = await loaded();

    await store.getState().connect("abc", { folder: "remote://abc/var/www" });

    expect(openLocation).toHaveBeenCalledWith("tab1", "remote://abc/var/www");
  });

  it("does not move a tab that has navigated elsewhere meanwhile", async () => {
    const answer = deferred<ConnectOutcome>();
    const gateway = fakeGateway({ connect: vi.fn(() => answer.promise) });
    const { store, openLocation, locations } = await loaded(gateway);

    const attempt = store.getState().connect("abc");
    locations.tab1 = "/tmp";
    answer.resolve({ status: "connected", startLocation: "remote://abc/home/ana", secretStorage: "notRequested" });
    await attempt;

    expect(openLocation).not.toHaveBeenCalled();
  });

  it("does not open anything in a tab that was closed meanwhile", async () => {
    const answer = deferred<ConnectOutcome>();
    const gateway = fakeGateway({ connect: vi.fn(() => answer.promise) });
    const { store, openLocation, locations } = await loaded(gateway);

    const attempt = store.getState().connect("abc");
    delete locations.tab1;
    answer.resolve({ status: "connected", startLocation: "remote://abc/home/ana", secretStorage: "notRequested" });
    await attempt;

    expect(openLocation).not.toHaveBeenCalled();
  });

  it("opens the password dialog and keeps the attempt when a secret is required", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({ status: "secretRequired", secretKind: "password", wasRejected: false }) as ConnectOutcome),
    });
    const { store } = await loaded(gateway);

    await store.getState().connect("abc");

    expect(store.getState().dialog).toEqual({
      kind: "secret",
      connectionId: "abc",
      secretKind: "password",
      wasRejected: false,
    });
    expect(store.getState().connectingIds).toEqual(["abc"]);
  });

  it("asks again and says so when the password was rejected", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({ status: "secretRequired", secretKind: "passphrase", wasRejected: true }) as ConnectOutcome),
    });
    const { store } = await loaded(gateway);

    await store.getState().connect("abc");

    expect(store.getState().dialog).toMatchObject({ kind: "secret", secretKind: "passphrase", wasRejected: true });
  });

  it("sends the typed secret once and then connects with it", async () => {
    const connect = vi
      .fn<RemoteConnectionsGateway["connect"]>()
      .mockResolvedValueOnce({ status: "secretRequired", secretKind: "password", wasRejected: false })
      .mockResolvedValueOnce({ status: "connected", startLocation: "remote://abc/home/ana", secretStorage: "saved" });
    const { store, openLocation } = await loaded(fakeGateway({ connect }));

    await store.getState().connect("abc");
    await store.getState().submitSecret("hunter2", true);

    expect(connect).toHaveBeenLastCalledWith({ connectionId: "abc", secret: "hunter2", remember: true });
    expect(openLocation).toHaveBeenCalledWith("tab1", "remote://abc/home/ana");
  });

  it("opens the identity dialog for a new server", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({
        status: "unknownServer",
        host: "web.example",
        port: 22,
        algorithm: "ssh-ed25519",
        fingerprint: "SHA256:abc",
      }) as ConnectOutcome),
    });
    const { store } = await loaded(gateway);

    await store.getState().connect("abc");

    expect(store.getState().dialog).toEqual({
      kind: "unknownServer",
      connectionId: "abc",
      host: "web.example",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: "SHA256:abc",
    });
  });

  it("trusts the server and connects again with the same secret", async () => {
    const connect = vi
      .fn<RemoteConnectionsGateway["connect"]>()
      .mockResolvedValueOnce({ status: "secretRequired", secretKind: "password", wasRejected: false })
      .mockResolvedValueOnce({
        status: "unknownServer",
        host: "web.example",
        port: 22,
        algorithm: "ssh-ed25519",
        fingerprint: "SHA256:abc",
      })
      .mockResolvedValueOnce({ status: "connected", startLocation: "remote://abc/home/ana", secretStorage: "notRequested" });
    const trustServer = vi.fn(async () => undefined);
    const { store, openLocation } = await loaded(fakeGateway({ connect, trustServer }));

    await store.getState().connect("abc");
    await store.getState().submitSecret("hunter2", false);
    await store.getState().trustAndConnect();

    expect(trustServer).toHaveBeenCalledWith("abc", "SHA256:abc");
    expect(connect).toHaveBeenLastCalledWith({ connectionId: "abc", secret: "hunter2", remember: false });
    expect(openLocation).toHaveBeenCalledTimes(1);
  });

  it("blocks the connection with a dialog when the identity changed", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({
        status: "serverChanged",
        host: "web.example",
        port: 22,
        algorithm: "ssh-ed25519",
        fingerprint: "SHA256:new",
        recordedIn: "system",
      }) as ConnectOutcome),
    });
    const { store, openLocation } = await loaded(gateway);

    await store.getState().connect("abc");

    expect(store.getState().dialog).toMatchObject({ kind: "serverChanged", recordedIn: "system" });
    expect(store.getState().connectingIds).toEqual([]);
    expect(openLocation).not.toHaveBeenCalled();
  });

  it("warns when the password could not be kept in the keychain", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({ status: "connected", startLocation: "remote://abc/", secretStorage: "unavailable" }) as ConnectOutcome),
    });
    const { store, notify } = await loaded(gateway);

    await store.getState().connect("abc");

    expect(notify).toHaveBeenCalledWith(KEYCHAIN_UNAVAILABLE_MESSAGE, "info");
    expect(KEYCHAIN_UNAVAILABLE_MESSAGE).toBe("The system keychain is not available, so the password was not saved");
  });

  it("shows a toast for a failed connection and ends the attempt", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => Promise.reject({ kind: "unreachable", message: "The server did not answer" })),
    });
    const { store, notify } = await loaded(gateway);

    await store.getState().connect("abc");

    expect(notify).toHaveBeenCalledWith("The server did not answer", "error");
    expect(store.getState().connectingIds).toEqual([]);
  });

  it("stays quiet when the backend reports that the attempt was cancelled", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => Promise.reject({ kind: "cancelled", message: "Cancelled" })),
    });
    const { store, notify } = await loaded(gateway);

    await store.getState().connect("abc");

    expect(notify).not.toHaveBeenCalled();
  });
});

describe("cancelling", () => {
  it("disconnects and ignores a late answer", async () => {
    const answer = deferred<ConnectOutcome>();
    const gateway = fakeGateway({ connect: vi.fn(() => answer.promise) });
    const { store, openLocation } = await loaded(gateway);

    const attempt = store.getState().connect("abc");
    store.getState().cancelConnecting();
    answer.resolve({ status: "connected", startLocation: "remote://abc/home/ana", secretStorage: "notRequested" });
    await attempt;

    expect(gateway.disconnect).toHaveBeenCalledWith("abc");
    expect(openLocation).not.toHaveBeenCalled();
    expect(store.getState().connectingIds).toEqual([]);
  });

  it("disconnects when the password dialog is closed", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({ status: "secretRequired", secretKind: "password", wasRejected: false }) as ConnectOutcome),
    });
    const { store } = await loaded(gateway);
    await store.getState().connect("abc");

    store.getState().closeDialog();

    expect(store.getState().dialog).toBeNull();
    expect(gateway.disconnect).toHaveBeenCalledWith("abc");
  });

  it("never keeps the typed secret in the store", async () => {
    const connect = vi
      .fn<RemoteConnectionsGateway["connect"]>()
      .mockResolvedValueOnce({ status: "secretRequired", secretKind: "password", wasRejected: false })
      .mockResolvedValueOnce({ status: "secretRequired", secretKind: "password", wasRejected: true });
    const { store } = await loaded(fakeGateway({ connect }));
    await store.getState().connect("abc");
    await store.getState().submitSecret("super-secret-value", true);

    expect(JSON.stringify(store.getState())).not.toContain("super-secret-value");
  });
});

describe("saving, removing and disconnecting", () => {
  it("saves a new connection and then lists it", async () => {
    const { store, gateway } = await loaded();

    await store.getState().saveConnection(
      { id: null, name: "Web", host: "web.example", port: 22, username: "ana", startFolder: null, authMethod: "password", privateKeyPath: null },
      false,
    );

    expect(gateway.saveConnection).toHaveBeenCalledWith(expect.objectContaining({ id: null, host: "web.example" }));
    expect(gateway.listConnections).toHaveBeenCalledTimes(2);
  });

  it("saves and connects when asked", async () => {
    const { store, gateway, openLocation } = await loaded();

    await store.getState().saveConnection(
      { id: "abc", name: "Web", host: "web.example", port: 22, username: "ana", startFolder: null, authMethod: "password", privateKeyPath: null },
      true,
    );

    expect(gateway.connect).toHaveBeenCalledWith({ connectionId: "abc", secret: null, remember: false });
    expect(openLocation).toHaveBeenCalled();
  });

  it("reports the server's refusal to save and keeps the form open", async () => {
    const gateway = fakeGateway({
      saveConnection: vi.fn(async () => Promise.reject({ kind: "invalidProfile", message: "Type a server name" })),
    });
    const { store, notify } = await loaded(gateway);
    store.getState().openNewConnection();

    await store.getState().saveConnection(
      { id: null, name: "", host: "", port: 22, username: "", startFolder: null, authMethod: "password", privateKeyPath: null },
      false,
    );

    expect(notify).toHaveBeenCalledWith("Type a server name", "error");
    expect(store.getState().dialog).toEqual({ kind: "form", connectionId: null });
  });

  it("removes a connection only after the confirmation and tells the tabs", async () => {
    const { store, gateway, closed } = await loaded();

    store.getState().requestRemove("abc");
    expect(gateway.removeConnection).not.toHaveBeenCalled();

    await store.getState().confirmRemove();

    expect(gateway.removeConnection).toHaveBeenCalledWith("abc");
    expect(closed).toEqual(["abc"]);
    expect(store.getState().dialog).toBeNull();
  });

  it("marks the tabs of a server as disconnected after disconnecting", async () => {
    const gateway = fakeGateway({
      listConnections: vi
        .fn()
        .mockResolvedValueOnce([{ ...PROFILE, isConnected: true }])
        .mockResolvedValue([PROFILE]),
    });
    const { store, closed } = await loaded(gateway);

    await store.getState().disconnect("abc");

    expect(closed).toEqual(["abc"]);
  });

  it("notes a connection that dropped while the list was refreshed", async () => {
    const gateway = fakeGateway({
      listConnections: vi
        .fn()
        .mockResolvedValueOnce([{ ...PROFILE, isConnected: true }])
        .mockResolvedValue([PROFILE]),
    });
    const { store, closed } = await loaded(gateway);

    await store.getState().load();

    expect(closed).toEqual(["abc"]);
  });

  it("opens the edit form for a saved connection", async () => {
    const { store } = await loaded();
    store.getState().openEditConnection("abc");
    expect(store.getState().dialog).toEqual({ kind: "form", connectionId: "abc" });
  });

  it("forgets the server identity and says so", async () => {
    const { store, gateway, notify } = await loaded();

    await store.getState().forgetServerIdentity("abc");

    expect(gateway.forgetServerIdentity).toHaveBeenCalledWith("abc");
    expect(notify).toHaveBeenCalledWith("Server identity forgotten", "info");
  });
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const CONNECTED: ConnectOutcome = { status: "connected", startLocation: "remote://abc/home/ana", secretStorage: "notRequested" };

describe("loading the saved connections", () => {
  it("is not loaded until the first list has arrived", async () => {
    const { store } = harness();
    expect(store.getState().isLoaded).toBe(false);

    await store.getState().load();

    expect(store.getState().isLoaded).toBe(true);
  });
});

describe("closing a dialog", () => {
  it("clears a changed-server dialog, whose attempt has already ended", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({
        status: "serverChanged",
        host: "web.example",
        port: 22,
        algorithm: "ssh-ed25519",
        fingerprint: "SHA256:new",
        recordedIn: "fithuner",
      }) as ConnectOutcome),
    });
    const { store } = await loaded(gateway);
    await store.getState().connect("abc");
    expect(store.getState().dialog?.kind).toBe("serverChanged");

    store.getState().closeDialog();

    expect(store.getState().dialog).toBeNull();
  });

  it("clears an identity dialog and ends the attempt", async () => {
    const gateway = fakeGateway({
      connect: vi.fn(async () => ({ status: "unknownServer", host: "h", port: 22, algorithm: "a", fingerprint: "f" }) as ConnectOutcome),
    });
    const { store, gateway: used } = await loaded(gateway);
    await store.getState().connect("abc");

    store.getState().closeDialog();

    expect(store.getState().dialog).toBeNull();
    expect(used.disconnect).toHaveBeenCalledWith("abc");
  });
});

describe("connecting again while an attempt is running", () => {
  it("waits for the disconnect of the old attempt before connecting", async () => {
    const disconnectAnswer = deferred<void>();
    const connect = vi.fn<RemoteConnectionsGateway["connect"]>().mockImplementationOnce(() => new Promise(() => undefined)).mockResolvedValueOnce(CONNECTED);
    const { store } = await loaded(fakeGateway({ connect, disconnect: vi.fn(() => disconnectAnswer.promise) }));

    void store.getState().connect("abc");
    const second = store.getState().connect("abc");
    await flush();
    expect(connect).toHaveBeenCalledTimes(1);

    disconnectAnswer.resolve();
    await second;
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("drops the new connect when a cancel arrives during the wait", async () => {
    const disconnectAnswer = deferred<void>();
    const connect = vi.fn<RemoteConnectionsGateway["connect"]>().mockImplementationOnce(() => new Promise(() => undefined)).mockResolvedValueOnce(CONNECTED);
    const { store } = await loaded(fakeGateway({ connect, disconnect: vi.fn(() => disconnectAnswer.promise) }));

    void store.getState().connect("abc");
    const second = store.getState().connect("abc");
    store.getState().cancelConnecting();
    disconnectAnswer.resolve();
    await second;

    expect(connect).toHaveBeenCalledTimes(1);
  });
});

describe("opening the start folder of a connected server", () => {
  const connectedWeb = { ...WEB, isConnected: true };

  it("opens the start folder of the profile without logging in", async () => {
    const { store, gateway, openLocation } = await loaded(fakeGateway({ listConnections: vi.fn(async () => [connectedWeb]) }));

    await store.getState().openStartFolder("abc");

    expect(openLocation).toHaveBeenCalledWith("tab1", "remote://abc/var/www");
    expect(gateway.connect).not.toHaveBeenCalled();
  });

  it("prefers the start location learned at the last connection", async () => {
    const { store, openLocation } = await loaded();
    await store.getState().connect("abc");

    await store.getState().openStartFolder("abc");

    expect(openLocation).toHaveBeenLastCalledWith("tab1", "remote://abc/home/ana");
  });

  it("starts the connect flow when the folder answers notConnected", async () => {
    const { store, gateway, openLocation } = await loaded(fakeGateway({ listConnections: vi.fn(async () => [connectedWeb]) }));
    openLocation.mockResolvedValueOnce("disconnected");

    await store.getState().openStartFolder("abc");

    expect(gateway.connect).toHaveBeenCalledWith({ connectionId: "abc", secret: null, remember: false });
  });

  it("connects when no start folder is known", async () => {
    const { store, gateway, openLocation } = await loaded(
      fakeGateway({ listConnections: vi.fn(async () => [{ ...WEB, startFolder: null }]) }),
    );

    await store.getState().openStartFolder("abc");

    expect(openLocation).not.toHaveBeenCalledWith(expect.anything(), "remote://abc/var/www");
    expect(gateway.connect).toHaveBeenCalledWith({ connectionId: "abc", secret: null, remember: false });
  });
});

describe("other tabs of a connection that opens", () => {
  it("is told when a connection opens", async () => {
    const { store, opened } = await loaded(fakeGateway({ connect: vi.fn(async () => CONNECTED) }));

    await store.getState().connect("abc");

    expect(opened).toEqual(["abc"]);
  });
});

const KEY_DRAFT = {
  id: null,
  name: "Web",
  host: "web.example",
  port: 22,
  username: "ana",
  startFolder: null,
  authMethod: "key" as const,
  privateKeyPath: null,
};

describe("choosing a key file", () => {
  it("returns the chosen path", async () => {
    const { store } = harness(fakeGateway({ pickPrivateKeyFile: vi.fn(async () => "/home/ana/.ssh/id_ed25519") }));

    await expect(store.getState().chooseKeyFile()).resolves.toEqual({ kind: "chosen", path: "/home/ana/.ssh/id_ed25519" });
  });

  it("reports a cancelled dialog without a message", async () => {
    const { store } = harness(fakeGateway({ pickPrivateKeyFile: vi.fn(async () => null) }));

    await expect(store.getState().chooseKeyFile()).resolves.toEqual({ kind: "cancelled" });
  });

  it("reports the message of a failed choice", async () => {
    const failing = fakeGateway({
      pickPrivateKeyFile: vi.fn(async () => Promise.reject({ kind: "keyUnreadable", message: "This is a public key" })),
    });
    const { store } = harness(failing);

    await expect(store.getState().chooseKeyFile()).resolves.toEqual({ kind: "failed", message: "This is a public key" });
  });
});

describe("saving a key path typed with ~/", () => {
  it("expands it with the home folder before saving", async () => {
    const gateway = fakeGateway();
    const store = createRemoteConnectionsStore({
      gateway,
      notify: vi.fn(),
      tabs: { activeSessionId: () => "tab1", locationOf: () => null, openLocation: vi.fn(async () => "opened" as const) },
      onConnectionClosed: vi.fn(),
      onConnectionOpened: vi.fn(),
      homePath: () => "/home/ana",
    });

    await store.getState().saveConnection({ ...KEY_DRAFT, privateKeyPath: "~/.ssh/id_ed25519" }, false);

    expect(gateway.saveConnection).toHaveBeenCalledWith(expect.objectContaining({ privateKeyPath: "/home/ana/.ssh/id_ed25519" }));
  });

  it("keeps an absolute key path as it is", async () => {
    const gateway = fakeGateway();
    const { store } = harness(gateway);

    await store.getState().saveConnection({ ...KEY_DRAFT, privateKeyPath: "/keys/id_ed25519" }, false);

    expect(gateway.saveConnection).toHaveBeenCalledWith(expect.objectContaining({ privateKeyPath: "/keys/id_ed25519" }));
  });
});

