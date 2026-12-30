import { connectionIdOf, serverPathOf } from "../../../shared/locations";
import { useRemoteConnections } from "../context/RemoteConnectionsContext";
import styles from "./RemoteDisconnectedView.module.css";

interface RemoteFolderErrorViewProps {
  /** The server folder that could not be listed, such as "remote://abc/var/gone". */
  path: string;
  sessionId: string;
  message: string;
}

export function RemoteFolderErrorView({ path, sessionId, message }: RemoteFolderErrorViewProps) {
  const openStartFolder = useRemoteConnections((state) => state.openStartFolder);
  const connectionId = connectionIdOf(path);

  return (
    <div className={styles.view}>
      <p className={styles.path}>{serverPathOf(path)}</p>
      <p className={styles.error} role="alert">
        {message}
      </p>
      {connectionId !== null && (
        <button type="button" className={styles.button} onClick={() => void openStartFolder(connectionId, { sessionId })}>
          Open start folder
        </button>
      )}
    </div>
  );
}
