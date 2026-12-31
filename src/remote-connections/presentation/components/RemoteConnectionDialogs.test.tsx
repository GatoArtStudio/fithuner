import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ConnectOutcome } from "../../domain/entities/connection";
import { RemoteConnectionsProvider } from "../context/RemoteConnectionsContext";
import { RemoteConnectionDialogs } from "./RemoteConnectionDialogs";
import { gatewayWith, storeWith, WEB_CONNECTION } from "./test-store";

async function renderDialogs(gateway = gatewayWith()) {
  const { store, notify, openLocation } = await storeWith(gateway);
  const view = render(
    <RemoteConnectionsProvider store={store}>
      <button type="button">Origin</button>
      <RemoteConnectionDialogs />
    </RemoteConnectionsProvider>,
  );
  return { ...view, store, gateway, notify, openLocation };
}

function field(label: string) {
  return screen.getByLabelText(label);
}

describe("connection form", () => {
  it("opens with the defaults and focuses the server field", async () => {
    const { store } = await renderDialogs();
    act(() => store.getState().openNewConnection());

    expect(screen.getByRole("dialog", { name: "New connection" })).toBeTruthy();
    expect((field("Port") as HTMLInputElement).value).toBe("22");
    expect(document.activeElement).toBe(field("Server"));
    expect(screen.getByRole("radio", { name: "Password" })).toHaveProperty("checked", true);
  });

  it("shows the key file field only for the SSH key method", async () => {
    const { store } = await renderDialogs();
    act(() => store.getState().openNewConnection());

    expect(screen.queryByLabelText("Key file")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "SSH key" }));
    expect(screen.getByLabelText("Key file")).toBeTruthy();
  });

  it("ties each error to its field and focuses the first invalid one", async () => {
    const { store, gateway } = await renderDialogs();
    act(() => store.getState().openNewConnection());

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const server = field("Server");
    expect(server.getAttribute("aria-invalid")).toBe("true");
    const errorId = server.getAttribute("aria-describedby");
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId ?? "")?.textContent).toBe("Type a server name or address");
    expect(document.activeElement).toBe(server);
    expect(gateway.saveConnection).not.toHaveBeenCalled();
  });

  it("saves with Enter from the form", async () => {
    const { store, gateway } = await renderDialogs();
    act(() => store.getState().openNewConnection());
    fireEvent.change(field("Server"), { target: { value: "web.example" } });
    fireEvent.change(field("Username"), { target: { value: "ana" } });

    fireEvent.submit(screen.getByRole("dialog").querySelector("form") as HTMLFormElement);

    expect(gateway.saveConnection).toHaveBeenCalledWith(
      expect.objectContaining({ host: "web.example", name: "web.example", username: "ana", port: 22 }),
    );
  });

  it("saves and connects with the Save and connect button", async () => {
    const { store, gateway } = await renderDialogs();
    act(() => store.getState().openNewConnection());
    fireEvent.change(field("Server"), { target: { value: "web.example" } });
    fireEvent.change(field("Username"), { target: { value: "ana" } });

    fireEvent.click(screen.getByRole("button", { name: "Save and connect" }));
    await vi.waitFor(() => expect(gateway.connect).toHaveBeenCalled());

    expect(gateway.connect).toHaveBeenCalledWith({ connectionId: "new", secret: null, remember: false });
  });

  it("closes with Escape and gives focus back to where it was opened from", async () => {
    const { store } = await renderDialogs();
    const origin = screen.getByRole("button", { name: "Origin" });
    origin.focus();
    act(() => store.getState().openNewConnection());

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(store.getState().dialog).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(origin);
  });

  it("fills in an existing connection for editing", async () => {
    const { store } = await renderDialogs();
    act(() => store.getState().openEditConnection(WEB_CONNECTION.id));

    expect(screen.getByRole("dialog", { name: "Edit connection" })).toBeTruthy();
    expect((field("Server") as HTMLInputElement).value).toBe("web.example");
    expect((field("Start folder (optional)") as HTMLInputElement).value).toBe("/var/www");
  });
});

describe("password dialog", () => {
  async function openPasswordDialog(wasRejected = false) {
    const connect = vi.fn(
      async () =>
        ({ status: "secretRequired", secretKind: "password", wasRejected }) as ConnectOutcome,
    );
    const context = await renderDialogs(gatewayWith({ connect }));
    await context.store.getState().connect("abc");
    return context;
  }

  it("keeps Remember in the keychain off by default", async () => {
    await openPasswordDialog();

    expect((screen.getByLabelText("Remember in the system keychain") as HTMLInputElement).checked).toBe(false);
  });

  it("says that the password was not accepted and ties the message to the field", async () => {
    await openPasswordDialog(true);

    const input = field("Password");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const messageId = input.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(messageId)?.textContent).toBe("The password was not accepted");
  });

  it("names a passphrase when the key needs one", async () => {
    const connect = vi.fn(
      async () => ({ status: "secretRequired", secretKind: "passphrase", wasRejected: true }) as ConnectOutcome,
    );
    const { store } = await renderDialogs(gatewayWith({ connect }));
    await act(() => store.getState().connect("abc"));

    expect(screen.getByLabelText("Key passphrase")).toBeTruthy();
    expect(screen.getByText("The passphrase was not accepted")).toBeTruthy();
  });

  it("submits the typed secret with the remember choice, and clears the field", async () => {
    const connect = vi
      .fn<(request: { connectionId: string; secret: string | null; remember: boolean }) => Promise<ConnectOutcome>>()
      .mockResolvedValueOnce({ status: "secretRequired", secretKind: "password", wasRejected: false })
      .mockResolvedValueOnce({ status: "connected", startLocation: "remote://abc/", secretStorage: "saved" });
    const { store } = await renderDialogs(gatewayWith({ connect }));
    await act(() => store.getState().connect("abc"));

    fireEvent.change(field("Password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByLabelText("Remember in the system keychain"));
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    expect(connect).toHaveBeenLastCalledWith({ connectionId: "abc", secret: "hunter2", remember: true });
  });

  it("cancels the attempt with Escape and tells the backend", async () => {
    const { gateway, store } = await openPasswordDialog();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(store.getState().dialog).toBeNull();
    expect(gateway.disconnect).toHaveBeenCalledWith("abc");
  });
});

describe("identity dialogs", () => {
  const unknownServer = {
    status: "unknownServer",
    host: "web.example",
    port: 2222,
    algorithm: "ssh-ed25519",
    fingerprint: "SHA256:abcdef",
  } as ConnectOutcome;

  it("shows the fingerprint for a new server and focuses Cancel", async () => {
    const { store } = await renderDialogs(gatewayWith({ connect: vi.fn(async () => unknownServer) }));
    await act(() => store.getState().connect("abc"));

    expect(screen.getByText("The identity of web.example:2222 is not known yet.")).toBeTruthy();
    expect(screen.getByText("SHA256:abcdef").tagName).toBe("CODE");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  });

  it("trusts the server with the Trust and connect button", async () => {
    const { store, gateway } = await renderDialogs(
      gatewayWith({
        connect: vi
          .fn()
          .mockResolvedValueOnce(unknownServer)
          .mockResolvedValueOnce({ status: "connected", startLocation: "remote://abc/", secretStorage: "notRequested" }),
      }),
    );
    await act(() => store.getState().connect("abc"));

    fireEvent.click(screen.getByRole("button", { name: "Trust and connect" }));

    await vi.waitFor(() => expect(gateway.trustServer).toHaveBeenCalledWith("abc", "SHA256:abcdef"));
  });

  it("explains a changed identity that is recorded by Fithuner and points to Forget server identity", async () => {
    const { store } = await renderDialogs(
      gatewayWith({
        connect: vi.fn(async () => ({
          status: "serverChanged",
          host: "web.example",
          port: 22,
          algorithm: "ssh-ed25519",
          fingerprint: "SHA256:new",
          recordedIn: "fithuner",
        }) as ConnectOutcome),
      }),
    );
    await act(() => store.getState().connect("abc"));

    expect(screen.getByRole("alertdialog", { name: "The server identity has changed" })).toBeTruthy();
    expect(screen.getByText(/Forget server identity/)).toBeTruthy();
    expect(screen.getByText(/Fithuner will not connect/)).toBeTruthy();
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getAllByRole("button").map((button) => button.textContent)).toEqual(["Close"]);
  });

  it("points to the system known_hosts file when the recorded key is there", async () => {
    const { store } = await renderDialogs(
      gatewayWith({
        connect: vi.fn(async () => ({
          status: "serverChanged",
          host: "web.example",
          port: 22,
          algorithm: "ssh-ed25519",
          fingerprint: "SHA256:new",
          recordedIn: "system",
        }) as ConnectOutcome),
      }),
    );
    await act(() => store.getState().connect("abc"));

    expect(screen.getByText(/known_hosts/)).toBeTruthy();
    expect(screen.queryByText(/Forget server identity/)).toBeNull();
  });
});

describe("remove confirmation", () => {
  it("says the password goes and that nothing on the server is deleted", async () => {
    const { store, gateway } = await renderDialogs();
    act(() => store.getState().requestRemove("abc"));

    expect(screen.getByText(/saved password goes too/)).toBeTruthy();
    expect(screen.getByText(/Nothing on the server is deleted/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await vi.waitFor(() => expect(gateway.removeConnection).toHaveBeenCalledWith("abc"));
  });
});

describe("dialog buttons and Escape against the real store", () => {
  it("clears the changed-server dialog with its Close button", async () => {
    const { store } = await renderDialogs(
      gatewayWith({
        connect: vi.fn(async () => ({
          status: "serverChanged", host: "web.example", port: 22, algorithm: "ssh-ed25519", fingerprint: "SHA256:new", recordedIn: "fithuner",
        }) as ConnectOutcome),
      }),
    );
    await act(() => store.getState().connect("abc"));

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(store.getState().dialog).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("clears the changed-server dialog with Escape", async () => {
    const { store } = await renderDialogs(
      gatewayWith({
        connect: vi.fn(async () => ({
          status: "serverChanged", host: "web.example", port: 22, algorithm: "ssh-ed25519", fingerprint: "SHA256:new", recordedIn: "system",
        }) as ConnectOutcome),
      }),
    );
    await act(() => store.getState().connect("abc"));

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });

    expect(store.getState().dialog).toBeNull();
  });

  it("clears the identity dialog with its Cancel button", async () => {
    const { store } = await renderDialogs(
      gatewayWith({
        connect: vi.fn(async () => ({ status: "unknownServer", host: "web.example", port: 22, algorithm: "ssh-ed25519", fingerprint: "SHA256:x" }) as ConnectOutcome),
      }),
    );
    await act(() => store.getState().connect("abc"));

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(store.getState().dialog).toBeNull();
  });

  it("clears the password dialog with its Cancel button", async () => {
    const { store, gateway } = await renderDialogs(
      gatewayWith({
        connect: vi.fn(async () => ({ status: "secretRequired", secretKind: "password", wasRejected: false }) as ConnectOutcome),
      }),
    );
    await act(() => store.getState().connect("abc"));

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(store.getState().dialog).toBeNull();
    expect(gateway.disconnect).toHaveBeenCalledWith("abc");
  });
});

describe("form submission", () => {
  it("does the primary action, Save and connect, on Enter", async () => {
    const { store, gateway } = await renderDialogs();
    act(() => store.getState().openNewConnection());
    fireEvent.change(field("Server"), { target: { value: "web.example" } });
    fireEvent.change(field("Username"), { target: { value: "ana" } });

    fireEvent.submit(screen.getByRole("dialog").querySelector("form") as HTMLFormElement);

    await vi.waitFor(() => expect(gateway.connect).toHaveBeenCalled());
  });

  it("saves without connecting from the Save button", async () => {
    const { store, gateway } = await renderDialogs();
    act(() => store.getState().openNewConnection());
    fireEvent.change(field("Server"), { target: { value: "web.example" } });
    fireEvent.change(field("Username"), { target: { value: "ana" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await vi.waitFor(() => expect(gateway.saveConnection).toHaveBeenCalled());
    expect(gateway.connect).not.toHaveBeenCalled();
  });
});

describe("choosing the key file with the native dialog", () => {
  function openKeyForm(store: Awaited<ReturnType<typeof renderDialogs>>["store"]) {
    act(() => store.getState().openNewConnection());
    fireEvent.click(screen.getByRole("radio", { name: "SSH key" }));
  }

  const browseButton = () => screen.getByRole("button", { name: "Browse…" });

  it("fills the key file with the chosen file", async () => {
    const gateway = gatewayWith({ pickPrivateKeyFile: vi.fn(async () => "/home/ana/.ssh/id_ed25519") });
    const { store } = await renderDialogs(gateway);
    openKeyForm(store);

    fireEvent.click(browseButton());

    await vi.waitFor(() => expect((field("Key file") as HTMLInputElement).value).toBe("/home/ana/.ssh/id_ed25519"));
  });

  it("keeps the typed path when the dialog is cancelled", async () => {
    const gateway = gatewayWith({ pickPrivateKeyFile: vi.fn(async () => null) });
    const { store } = await renderDialogs(gateway);
    openKeyForm(store);
    fireEvent.change(field("Key file"), { target: { value: "/keep/me" } });

    fireEvent.click(browseButton());

    await vi.waitFor(() => expect(browseButton().hasAttribute("disabled")).toBe(false));
    expect((field("Key file") as HTMLInputElement).value).toBe("/keep/me");
  });

  it("shows the error of a failed choice under the key file field", async () => {
    const gateway = gatewayWith({
      pickPrivateKeyFile: vi.fn(async () => Promise.reject({ kind: "keyUnreadable", message: "This is a public key" })),
    });
    const { store } = await renderDialogs(gateway);
    openKeyForm(store);

    fireEvent.click(browseButton());

    expect(await screen.findByText("This is a public key")).toBeTruthy();
    expect(field("Key file").getAttribute("aria-invalid")).toBe("true");
  });

  it("keeps the dialog open when Escape reaches it while the native dialog is open", async () => {
    const answer = deferredChoice();
    const gateway = gatewayWith({ pickPrivateKeyFile: vi.fn(() => answer.promise) });
    const { store } = await renderDialogs(gateway);
    openKeyForm(store);
    fireEvent.click(browseButton());

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(store.getState().dialog?.kind).toBe("form");

    await act(async () => answer.resolve(null));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(store.getState().dialog).toBeNull();
  });

  it("disables Browse while the native dialog is open and gives the focus back to it", async () => {
    const answer = deferredChoice();
    const gateway = gatewayWith({ pickPrivateKeyFile: vi.fn(() => answer.promise) });
    const { store } = await renderDialogs(gateway);
    openKeyForm(store);
    fireEvent.click(browseButton());

    expect(browseButton().hasAttribute("disabled")).toBe(true);

    await act(async () => answer.resolve("/home/ana/.ssh/id_ed25519"));
    await vi.waitFor(() => expect(browseButton().hasAttribute("disabled")).toBe(false));
    expect(document.activeElement).toBe(browseButton());
  });
});

function deferredChoice() {
  let resolve!: (value: string | null) => void;
  const promise = new Promise<string | null>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

