import { fireEvent, render, screen, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createRemoteConnectionsStore } from "../../application/stores/remote-connections-store";
import { RemoteConnectionsProvider } from "../context/RemoteConnectionsContext";
import { RemoteDisconnectedView } from "./RemoteDisconnectedView";
import { gatewayWith, storeWith, WEB_CONNECTION } from "./test-store";

async function renderView(connections = [WEB_CONNECTION]) {
  const gateway = gatewayWith({ listConnections: vi.fn(async () => connections) });
  const { store, openLocation } = await storeWith(gateway);
  render(
    <RemoteConnectionsProvider store={store}>
      <RemoteDisconnectedView path="remote://abc/var/www" sessionId="tab1" />
    </RemoteConnectionsProvider>,
  );
  return { gateway, openLocation, store };
}

describe("RemoteDisconnectedView", () => {
  it("says the connection is not connected and shows the folder on the server", async () => {
    await renderView();

    expect(screen.getByText("Web is not connected")).toBeTruthy();
    expect(screen.getByText("/var/www")).toBeTruthy();
  });

  it("reconnects and opens that same folder in the same tab", async () => {
    const { gateway, openLocation } = await renderView();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Connect" })));

    expect(gateway.connect).toHaveBeenCalledWith({ connectionId: "abc", secret: null, remember: false });
    expect(openLocation).toHaveBeenCalledWith("tab1", "remote://abc/var/www");
  });

  it("says the connection was removed and offers no button", async () => {
    await renderView([]);

    expect(screen.getByText("This connection was removed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
  });
});

describe("before the saved connections are loaded", () => {
  it("does not say the connection was removed", () => {
    const store = createRemoteConnectionsStore({
      gateway: gatewayWith(),
      notify: vi.fn(),
      tabs: { activeSessionId: () => "tab1", locationOf: () => null, openLocation: vi.fn(async () => "opened" as const) },
      onConnectionClosed: vi.fn(),
      onConnectionOpened: vi.fn(),
    });
    render(
      <RemoteConnectionsProvider store={store}>
        <RemoteDisconnectedView path="remote://abc/var/www" sessionId="tab1" />
      </RemoteConnectionsProvider>,
    );

    expect(screen.queryByText("This connection was removed")).toBeNull();
    expect(screen.getByText("Loading…")).toBeTruthy();
  });
});
