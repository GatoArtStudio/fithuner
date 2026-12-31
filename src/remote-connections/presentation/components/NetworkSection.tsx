import { useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ContextMenu, type ContextMenuItem } from "../../../shared/components/ContextMenu";
import { SidebarItem } from "../../../navigation";
import type { ConnectionSummary } from "../../domain/entities/connection";
import { useRemoteConnections } from "../context/RemoteConnectionsContext";
import styles from "./NetworkSection.module.css";

interface ConnectionMenu {
  connectionId: string;
  trigger: HTMLButtonElement;
  x: number;
  y: number;
}

function statusOf(connection: ConnectionSummary, isConnecting: boolean): string | null {
  if (isConnecting) return "Connecting…";
  return connection.isConnected ? "Connected" : null;
}

export function NetworkSection() {
  const headingId = useId();
  const connections = useRemoteConnections((state) => state.connections);
  const connectingIds = useRemoteConnections((state) => state.connectingIds);
  const connect = useRemoteConnections((state) => state.connect);
  const openStartFolder = useRemoteConnections((state) => state.openStartFolder);
  const cancelConnecting = useRemoteConnections((state) => state.cancelConnecting);
  const disconnect = useRemoteConnections((state) => state.disconnect);
  const forgetServerIdentity = useRemoteConnections((state) => state.forgetServerIdentity);
  const openNewConnection = useRemoteConnections((state) => state.openNewConnection);
  const openEditConnection = useRemoteConnections((state) => state.openEditConnection);
  const requestRemove = useRemoteConnections((state) => state.requestRemove);
  const [menu, setMenu] = useState<ConnectionMenu | null>(null);

  function openMenuAtPointer(event: MouseEvent<HTMLButtonElement>, connectionId: string) {
    event.preventDefault();
    setMenu({ connectionId, trigger: event.currentTarget, x: event.clientX, y: event.clientY });
  }

  function openMenuFromKeyboard(event: KeyboardEvent<HTMLButtonElement>, connectionId: string) {
    const isMenuKey = event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
    if (!isMenuKey) return;
    event.preventDefault();
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    setMenu({ connectionId, trigger: event.currentTarget, x: left, y: bottom });
  }

  function closeMenu() {
    menu?.trigger.focus();
    setMenu(null);
  }

  function menuItemsFor(connection: ConnectionSummary): ContextMenuItem[] {
    const items: ContextMenuItem[] = [{ label: "Edit", onSelect: () => openEditConnection(connection.id) }];
    if (connection.isConnected) {
      items.push({ label: "Disconnect", onSelect: () => void disconnect(connection.id) });
    }
    if (connectingIds.includes(connection.id)) {
      items.push({ label: "Cancel connecting", onSelect: cancelConnecting });
    }
    items.push({ label: "Forget server identity", onSelect: () => void forgetServerIdentity(connection.id) });
    items.push("separator", {
      label: "Remove",
      isDanger: true,
      onSelect: () => requestRemove(connection.id),
    });
    return items;
  }

  const menuConnection = menu ? connections.find((connection) => connection.id === menu.connectionId) : undefined;

  return (
    <div className={styles.group} role="group" aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        Network
      </h2>
      {connections.map((connection) => {
        const isConnecting = connectingIds.includes(connection.id);
        const status = statusOf(connection, isConnecting);
        return (
          <SidebarItem
            key={connection.id}
            icon="server"
            label={connection.name}
            labelClassName={styles.label}
            className={styles.server}
            title={`${connection.username}@${connection.host}`}
            isCurrent={false}
            aria-busy={isConnecting || undefined}
            onClick={() => {
              if (isConnecting) return;
              if (connection.isConnected) void openStartFolder(connection.id);
              else void connect(connection.id);
            }}
            onContextMenu={(event) => openMenuAtPointer(event, connection.id)}
            onKeyDown={(event) => openMenuFromKeyboard(event, connection.id)}
          >
            {status !== null && (
              <span className={styles.status} aria-live="polite">
                {status}
              </span>
            )}
          </SidebarItem>
        );
      })}
      <SidebarItem
        icon="plus"
        label="Add connection"
        isCurrent={false}
        onClick={openNewConnection}
      />
      {menu && menuConnection && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItemsFor(menuConnection)} onClose={closeMenu} />
      )}
    </div>
  );
}
