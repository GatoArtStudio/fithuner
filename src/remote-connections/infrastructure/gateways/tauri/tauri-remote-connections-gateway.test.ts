import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { tauriRemoteConnectionsGateway } from "./tauri-remote-connections-gateway";

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
});

describe("tauriRemoteConnectionsGateway", () => {
  it("lists connections with the list command", async () => {
    await tauriRemoteConnectionsGateway.listConnections();
    expect(invoke).toHaveBeenCalledWith("list_connections");
  });

  it("sends the profile inside the connection argument", async () => {
    const draft = {
      id: null,
      name: "Web",
      host: "web.example",
      port: 22,
      username: "ana",
      startFolder: null,
      authMethod: "password" as const,
      privateKeyPath: null,
    };
    await tauriRemoteConnectionsGateway.saveConnection(draft);
    expect(invoke).toHaveBeenCalledWith("save_connection", { connection: draft });
  });

  it("sends the secret and the remember choice with the connect request", async () => {
    await tauriRemoteConnectionsGateway.connect({ connectionId: "abc", secret: "pw", remember: true });
    expect(invoke).toHaveBeenCalledWith("connect_to_server", { connectionId: "abc", secret: "pw", remember: true });
  });

  it("uses the command names of the backend contract", async () => {
    await tauriRemoteConnectionsGateway.removeConnection("abc");
    await tauriRemoteConnectionsGateway.trustServer("abc", "SHA256:x");
    await tauriRemoteConnectionsGateway.forgetServerIdentity("abc");
    await tauriRemoteConnectionsGateway.disconnect("abc");

    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      "remove_connection",
      "trust_server",
      "forget_server_identity",
      "disconnect_from_server",
    ]);
    expect(invoke).toHaveBeenCalledWith("trust_server", { connectionId: "abc", fingerprint: "SHA256:x" });
  });

  it("asks the native dialog for a key file and returns the chosen path", async () => {
    invoke.mockResolvedValueOnce("/home/ana/.ssh/id_ed25519");

    await expect(tauriRemoteConnectionsGateway.pickPrivateKeyFile()).resolves.toBe("/home/ana/.ssh/id_ed25519");
    expect(invoke).toHaveBeenCalledWith("pick_private_key_file");
  });

  it("returns null when the dialog is cancelled", async () => {
    invoke.mockResolvedValueOnce(null);

    await expect(tauriRemoteConnectionsGateway.pickPrivateKeyFile()).resolves.toBeNull();
  });
});
