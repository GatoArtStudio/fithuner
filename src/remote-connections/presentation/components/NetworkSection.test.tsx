import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ConnectionSummary } from "../../domain/entities/connection";
import { RemoteConnectionsProvider } from "../context/RemoteConnectionsContext";
import { NetworkSection } from "./NetworkSection";
import { RemoteConnectionDialogs } from "./RemoteConnectionDialogs";
import { gatewayWith, storeWith, WEB_CONNECTION } from "./test-store";

async function renderSection(
  connections: ConnectionSummary[] = [WEB_CONNECTION],
  overrides: Parameters<typeof gatewayWith>[0] = {},
) {
  const gateway = gatewayWith({ listConnections: vi.fn(async () => connections), ...overrides });
  const context = await storeWith(gateway);
  const view = render(
    <RemoteConnectionsProvider store={context.store}>
      <nav>
        <NetworkSection />
      </nav>
      <RemoteConnectionDialogs />
    </RemoteConnectionsProvider>,
  );
  return { ...view, ...context, gateway };
}

function group() {
  return screen.getByRole("group", { name: "Network" });
}

describe("Network section", () => {
  it("lists each connection by name, then the add row", async () => {
    await renderSection();

    const names = within(group())
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(names).toEqual(["Web", "Add connection"]);
  });

  it("says when a server is connected", async () => {
    await renderSection([{ ...WEB_CONNECTION, isConnected: true }]);
    expect(within(group()).getByText("Connected").getAttribute("aria-live")).toBe("polite");
  });

  it("says Connecting while an attempt is running, and cancels it from the menu", async () => {
    const { store, gateway } = await renderSection([WEB_CONNECTION], {
      connect: vi.fn(() => new Promise<never>(() => undefined)),
    });
    act(() => {
      void store.getState().connect("abc");
    });

    expect(await screen.findByText("Connecting…")).toBeTruthy();
    fireEvent.contextMenu(screen.getByRole("button", { name: /Web/ }), { clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Cancel connecting" }));

    expect(gateway.disconnect).toHaveBeenCalledWith("abc");
    expect(screen.queryByText("Connecting…")).toBeNull();
  });

  it("opens the start folder by clicking a connected server again, without logging in", async () => {
    const { gateway, openLocation } = await renderSection([{ ...WEB_CONNECTION, isConnected: true }]);

    fireEvent.click(screen.getByRole("button", { name: /Web/ }));

    await vi.waitFor(() => expect(openLocation).toHaveBeenCalledWith("tab1", "remote://abc/var/www"));
    expect(gateway.connect).not.toHaveBeenCalled();
  });

  it("does not start a second attempt while one is running", async () => {
    const { store, gateway } = await renderSection();
    await act(() => store.getState().connect("abc"));

    expect(gateway.connect).toHaveBeenCalledTimes(1);
  });

  it("offers Disconnect only for a connected server", async () => {
    await renderSection();
    fireEvent.contextMenu(screen.getByRole("button", { name: /Web/ }), { clientX: 10, clientY: 10 });
    expect(screen.queryByRole("menuitem", { name: "Disconnect" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Forget server identity" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Remove" })).toBeTruthy();
  });

  it("offers Disconnect for a connected server and runs it", async () => {
    const { gateway } = await renderSection([{ ...WEB_CONNECTION, isConnected: true }]);
    fireEvent.contextMenu(screen.getByRole("button", { name: /Web/ }), { clientX: 10, clientY: 10 });

    fireEvent.click(screen.getByRole("menuitem", { name: "Disconnect" }));

    await vi.waitFor(() => expect(gateway.disconnect).toHaveBeenCalledWith("abc"));
  });

  it("opens the same menu from the keyboard with Shift+F10", async () => {
    await renderSection();
    fireEvent.keyDown(screen.getByRole("button", { name: /Web/ }), { key: "F10", shiftKey: true });

    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeTruthy();
  });

  it("asks before removing and does not remove on Cancel", async () => {
    const { gateway } = await renderSection();
    fireEvent.contextMenu(screen.getByRole("button", { name: /Web/ }), { clientX: 10, clientY: 10 });

    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    expect(screen.getByRole("alertdialog", { name: "Remove this connection?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(gateway.removeConnection).not.toHaveBeenCalled();
  });

  it("opens the new connection form from Add connection", async () => {
    await renderSection();

    fireEvent.click(screen.getByRole("button", { name: "Add connection" }));

    expect(screen.getByRole("dialog", { name: "New connection" })).toBeTruthy();
  });
});
