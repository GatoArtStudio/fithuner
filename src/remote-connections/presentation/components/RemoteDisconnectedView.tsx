import { connectionIdOf, serverPathOf } from "../../../shared/locations";
import { connectionNameOf } from "../../domain/services/connection-labels";
import { useRemoteConnections } from "../context/RemoteConnectionsContext";
import styles from "./RemoteDisconnectedView.module.css";

interface RemoteDisconnectedViewProps {
  /** The server folder the tab was showing, such as "remote://abc/var/www". */
  path: string;
  sessionId: string;
}

export function RemoteDisconnectedView({ path, sessionId }: RemoteDisconnectedViewProps) {
  const connections = useRemoteConnections((state) => state.connections);
  const connectingIds = useRemoteConnections((state) => state.connectingIds);
  const connect = useRemoteConnections((state) => state.connect);
  const isLoaded = useRemoteConnections((state) => state.isLoaded);
  const connectionId = connectionIdOf(path);
  const isRemoved = connectionId === null || !connections.some((connection) => connection.id === connectionId);

  if (!isLoaded) {
    return (
      <div className={styles.view}>
        <p className={styles.title}>Loading…</p>
      </div>
    );
  }

  if (isRemoved || connectionId === null) {
    return (
      <div className={styles.view}>
        <p className={styles.title}>This connection was removed</p>
      </div>
    );
  }

  const name = connectionNameOf(connections, connectionId);
  const isConnecting = connectingIds.includes(connectionId);
  return (
    <div className={styles.view}>
      <p className={styles.title}>{name} is not connected</p>
      <p className={styles.path}>{serverPathOf(path)}</p>
      <button
        type="button"
        className={styles.button}
        disabled={isConnecting}
        onClick={() => void connect(connectionId, { sessionId, folder: path })}
      >
        {isConnecting ? "Connecting…" : "Connect"}
      </button>
    </div>
  );
}
