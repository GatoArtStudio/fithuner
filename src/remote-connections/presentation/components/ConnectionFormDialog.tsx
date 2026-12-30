import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { ModalDialog } from "../../../shared/components/ModalDialog";
import formStyles from "../../../shared/components/dialog-form.module.css";
import { connectionFormFrom, draftFromForm, EMPTY_CONNECTION_FORM, hasConnectionFormErrors, validateConnectionForm, type ConnectionFormErrors, type ConnectionFormField, type ConnectionFormValues } from "../../domain/services/connection-form";
import type { AuthMethod } from "../../domain/entities/connection";
import { useRemoteConnections } from "../context/RemoteConnectionsContext";

interface ConnectionFormDialogProps {
  connectionId: string | null;
}

const AUTH_CHOICES: { method: AuthMethod; label: string }[] = [
  { method: "password", label: "Password" },
  { method: "key", label: "SSH key" },
  { method: "agent", label: "SSH agent" },
];

export function ConnectionFormDialog({ connectionId }: ConnectionFormDialogProps) {
  const existing = useRemoteConnections((state) =>
    connectionId === null ? undefined : state.connections.find((connection) => connection.id === connectionId),
  );
  const saveConnection = useRemoteConnections((state) => state.saveConnection);
  const closeDialog = useRemoteConnections((state) => state.closeDialog);
  const chooseKeyFile = useRemoteConnections((state) => state.chooseKeyFile);
  const [isChoosingKeyFile, setIsChoosingKeyFile] = useState(false);
  const browseButtonRef = useRef<HTMLButtonElement>(null);
  const shouldReturnToBrowseRef = useRef(false);
  const [values, setValues] = useState<ConnectionFormValues>(() =>
    existing ? connectionFormFrom(existing) : { ...EMPTY_CONNECTION_FORM },
  );
  const [errors, setErrors] = useState<ConnectionFormErrors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const shouldFocusErrorRef = useRef(false);

  useEffect(() => {
    if (!shouldFocusErrorRef.current) return;
    shouldFocusErrorRef.current = false;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  function update(field: keyof ConnectionFormValues) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setValues((current) => ({ ...current, [field]: event.target.value }));
      if (field in errors) setErrors((current) => ({ ...current, [field as ConnectionFormField]: undefined }));
    };
  }

  function submit(connectAfter: boolean) {
    const found = validateConnectionForm(values);
    if (hasConnectionFormErrors(found)) {
      shouldFocusErrorRef.current = true;
      setErrors(found);
      return;
    }
    void saveConnection(draftFromForm(values, connectionId), connectAfter);
  }

  useEffect(() => {
    if (isChoosingKeyFile || !shouldReturnToBrowseRef.current) return;
    shouldReturnToBrowseRef.current = false;
    browseButtonRef.current?.focus();
  }, [isChoosingKeyFile]);

  async function browseForKeyFile() {
    setIsChoosingKeyFile(true);
    const choice = await chooseKeyFile();
    shouldReturnToBrowseRef.current = true;
    setIsChoosingKeyFile(false);
    if (choice.kind === "chosen") {
      setValues((current) => ({ ...current, privateKeyPath: choice.path }));
      setErrors((current) => ({ ...current, privateKeyPath: undefined }));
    } else if (choice.kind === "failed") {
      setErrors((current) => ({ ...current, privateKeyPath: choice.message }));
    }
  }

  // The native dialog is a separate window, so a key press that reaches this one must not close the form under it.
  function closeUnlessChoosing() {
    if (!isChoosingKeyFile) closeDialog();
  }

  const title = connectionId === null ? "New connection" : "Edit connection";
  const usesKey = values.authMethod === "key";
  const defaultName = values.host.trim() || "the server";

  return (
    <ModalDialog title={title} onClose={closeUnlessChoosing}>
      <form
        ref={formRef}
        className={formStyles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit(true);
        }}
      >
        <TextField id="name" label="Name" value={values.name} placeholder={defaultName} onChange={update("name")} />
        <TextField
          id="host"
          label="Server"
          value={values.host}
          error={errors.host}
          onChange={update("host")}
          placeholder="example.com"
          initialFocus
        />
        <TextField id="port" label="Port" value={values.port} error={errors.port} onChange={update("port")} inputMode="numeric" />
        <TextField id="username" label="Username" value={values.username} error={errors.username} onChange={update("username")} />
        <TextField
          id="startFolder"
          label="Start folder (optional)"
          value={values.startFolder}
          error={errors.startFolder}
          onChange={update("startFolder")}
          placeholder="/var/www"
        />
        <fieldset className={formStyles.field}>
          <legend className={formStyles.label}>Sign in with</legend>
          <div className={formStyles.choices}>
            {AUTH_CHOICES.map((choice) => (
              <label key={choice.method} className={formStyles.choice}>
                <input
                  type="radio"
                  name="authMethod"
                  value={choice.method}
                  checked={values.authMethod === choice.method}
                  onChange={() => setValues((current) => ({ ...current, authMethod: choice.method }))}
                />
                {choice.label}
              </label>
            ))}
          </div>
        </fieldset>
        {usesKey && (
          <TextField
            id="privateKeyPath"
            label="Key file"
            value={values.privateKeyPath}
            error={errors.privateKeyPath}
            onChange={update("privateKeyPath")}
            placeholder="/home/me/.ssh/id_ed25519"
            action={
              <button
                ref={browseButtonRef}
                type="button"
                className={formStyles.button}
                disabled={isChoosingKeyFile}
                onClick={() => void browseForKeyFile()}
              >
                Browse…
              </button>
            }
          />
        )}
        <div className={formStyles.actions}>
          <button type="button" className={formStyles.button} onClick={closeUnlessChoosing}>
            Cancel
          </button>
          <button type="button" className={formStyles.button} onClick={() => submit(false)}>
            Save
          </button>
          <button type="submit" className={`${formStyles.button} ${formStyles.primary}`}>
            Save and connect
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  error?: string;
  inputMode?: "numeric";
  initialFocus?: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** A control placed beside the input, such as Browse. */
  action?: ReactNode;
}

function TextField({ id, label, value, placeholder, error, inputMode, initialFocus, onChange, action }: TextFieldProps) {
  const inputId = `connection-${id}`;
  const errorId = `${inputId}-error`;
  return (
    <FieldShell id={inputId} label={label}>
      <div className={formStyles.inputRow}>
        <input
          id={inputId}
          className={formStyles.input}
          type="text"
          value={value}
          placeholder={placeholder}
          inputMode={inputMode}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error !== undefined}
          aria-describedby={error === undefined ? undefined : errorId}
          data-initial-focus={initialFocus ? "" : undefined}
          onChange={onChange}
        />
        {action}
      </div>
      {error !== undefined && (
        <p id={errorId} className={formStyles.error}>
          {error}
        </p>
      )}
    </FieldShell>
  );
}

function FieldShell({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className={formStyles.field}>
      <label htmlFor={id} className={formStyles.label}>
        {label}
      </label>
      {children}
    </div>
  );
}
