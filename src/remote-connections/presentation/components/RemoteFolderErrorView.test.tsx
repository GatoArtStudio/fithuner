import { fireEvent, render, screen, act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RemoteConnectionsProvider } from "../context/RemoteConnectionsContext";
import { RemoteFolderErrorView } from "./RemoteFolderErrorView";
import { gatewayWith, storeWith, WEB_CONNECTION } from "./test-store";

describe("RemoteFolderErrorView", () => {
  it("keeps the folder on the server and shows the error", async () => {
    const { store } = await storeWith(gatewayWith());
    render(
      <RemoteConnectionsProvider store={store}>
        <RemoteFolderErrorView path="remote://abc/var/gone" sessionId="tab1" message="This folder does not exist" />
      </RemoteConnectionsProvider>,
    );

    expect(screen.getByText("/var/gone")).toBeTruthy();
    expect(screen.getByText("This folder does not exist")).toBeTruthy();
  });

  it("opens the start folder of the server in the same tab", async () => {
    const { store, openLocation } = await storeWith(gatewayWith());
    await act(() => store.getState().load());
    render(
      <RemoteConnectionsProvider store={store}>
        <RemoteFolderErrorView path="remote://abc/var/gone" sessionId="tab1" message="Missing" />
      </RemoteConnectionsProvider>,
    );

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open start folder" })));

    expect(openLocation).toHaveBeenCalledWith("tab1", `remote://abc/var/www`);
    expect(WEB_CONNECTION.startFolder).toBe("/var/www");
  });
});
