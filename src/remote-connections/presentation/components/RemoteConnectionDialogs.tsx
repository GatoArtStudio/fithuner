import { useState, type ChangeEvent } from "react";
import { ConfirmDialog } from "../../../shared/components/ConfirmDialog";
import { ModalDialog } from "../../../shared/components/ModalDialog";
import formStyles from "../../../shared/components/dialog-form.module.css";
import { connectionNameOf, serverAddressOf } from "../../domain/services/connection-labels";
import { useRemoteConnections } from "../context/RemoteConnectionsContext";
import { ConnectionFormDialog } from "./ConnectionFormDialog";

/** The one dialog of the remote connections flow that is open, if any. */
export function RemoteConnectionDialogs() {
  const dialog = useRemoteConnections((state) => state.dialog);
  if (dialog === null) return null;

  switch (dialog.kind) {
    case "form":
      return <ConnectionFormDialog connectionId={dialog.connectionId} />;
    case "secret":
      return <SecretDialog />;
    case "unknownServer":
      return <TrustServerDialog />;
    case "serverChanged":
      return <ChangedServerDialog />;
    case "remove":
      return <RemoveConnectionDialog />;
  }
}

function SecretDialog() {
  const dialog = useRemoteConnections((state) => (state.dialog?.kind === "secret" ? state.dialog : null));
  const connections = useRemoteConnections((state) => state.connections);
  const submitSecret = useRemoteConnections((state) => state.submitSecret);
  const closeDialog = useRemoteConnections((state) => state.closeDialog);
  const [secret, setSecret] = useState("");
  const [remember, setRemember] = useState(false);
  if (dialog === null) return null;

  const isPassphrase = dialog.secretKind === "passphrase";
  const name = connectionNameOf(connections, dialog.connectionId);
  const fieldLabel = isPassphrase ? "Key passphrase" : "Password";
  const rejectedText = isPassphrase ? "The passphrase was not accepted" : "The password was not accepted";
  const errorId = "remote-secret-error";

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setSecret(event.target.value);
  }

  return (
    <ModalDialog title={`${isPassphrase ? "Passphrase" : "Password"} for ${name}`} onClose={closeDialog}>
      <form
        className={formStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          const typed = secret;
          setSecret("");
          void submitSecret(typed, remember);
        }}
      >
        <div className={formStyles.field}>
          <label htmlFor="remote-secret" className={formStyles.label}>
            {fieldLabel}
          </label>
          <input
            id="remote-secret"
            className={formStyles.input}
            type="password"
            value={secret}
            autoComplete="off"
            data-initial-focus=""
            aria-invalid={dialog.wasRejected}
            aria-describedby={dialog.wasRejected ? errorId : undefined}
            onChange={handleChange}
          />
          {dialog.wasRejected && (
            <p id={errorId} className={formStyles.error}>
              {rejectedText}
            </p>
          )}
        </div>
        <label className={formStyles.checkbox}>
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Remember in the system keychain
        </label>
        <div className={formStyles.actions}>
          <button type="button" className={formStyles.button} onClick={closeDialog}>
            Cancel
          </button>
          <button type="submit" className={`${formStyles.button} ${formStyles.primary}`}>
            Connect
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

function TrustServerDialog() {
  const dialog = useRemoteConnections((state) => (state.dialog?.kind === "unknownServer" ? state.dialog : null));
  const trustAndConnect = useRemoteConnections((state) => state.trustAndConnect);
  const closeDialog = useRemoteConnections((state) => state.closeDialog);
  if (dialog === null) return null;

  const address = serverAddressOf(dialog);
  return (
    <ModalDialog title="Trust this server?" onClose={closeDialog}>
      <div className={formStyles.form}>
        <p className={formStyles.message}>The identity of {address} is not known yet.</p>
        <p className={formStyles.message}>
          Algorithm: <code className={formStyles.code}>{dialog.algorithm}</code>
        </p>
        <p className={formStyles.message}>
          Fingerprint: <code className={formStyles.code}>{dialog.fingerprint}</code>
        </p>
        <p className={formStyles.message}>
          Compare this fingerprint with the one from the server&apos;s administrator before you continue.
        </p>
        <div className={formStyles.actions}>
          <button type="button" className={formStyles.button} data-initial-focus="" onClick={closeDialog}>
            Cancel
          </button>
          <button
            type="button"
            className={`${formStyles.button} ${formStyles.primary}`}
            onClick={() => void trustAndConnect()}
          >
            Trust and connect
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}

function ChangedServerDialog() {
  const dialog = useRemoteConnections((state) => (state.dialog?.kind === "serverChanged" ? state.dialog : null));
  const closeDialog = useRemoteConnections((state) => state.closeDialog);
  if (dialog === null) return null;

  const address = serverAddressOf(dialog);
  const nextStep =
    dialog.recordedIn === "fithuner"
      ? "To connect again, open the menu of this connection and choose Forget server identity, after you have checked the server."
      : "The recorded key is in the system's known_hosts file. Remove that entry there before you connect again.";
  return (
    <ModalDialog title="The server identity has changed" role="alertdialog" onClose={closeDialog}>
      <div className={formStyles.form}>
        <p className={formStyles.message}>
          The identity of {address} is not the one Fithuner recorded. This can be an attack, or the server may have been
          reinstalled. Fithuner will not connect.
        </p>
        <p className={formStyles.message}>
          New fingerprint: <code className={formStyles.code}>{dialog.fingerprint}</code>
        </p>
        <p className={formStyles.message}>{nextStep}</p>
        <div className={formStyles.actions}>
          <button type="button" className={`${formStyles.button} ${formStyles.primary}`} data-initial-focus="" onClick={closeDialog}>
            Close
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}

function RemoveConnectionDialog() {
  const dialog = useRemoteConnections((state) => (state.dialog?.kind === "remove" ? state.dialog : null));
  const connections = useRemoteConnections((state) => state.connections);
  const confirmRemove = useRemoteConnections((state) => state.confirmRemove);
  const closeDialog = useRemoteConnections((state) => state.closeDialog);
  if (dialog === null) return null;

  const name = connectionNameOf(connections, dialog.connectionId);
  return (
    <ConfirmDialog
      title="Remove this connection?"
      message={`${name} will be removed and its saved password goes too. Nothing on the server is deleted.`}
      confirmLabel="Remove"
      isDanger
      onConfirm={() => void confirmRemove()}
      onCancel={closeDialog}
    />
  );
}
