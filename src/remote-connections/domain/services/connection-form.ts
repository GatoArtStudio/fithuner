import type { AuthMethod, ConnectionDraft } from "../entities/connection";

export const DEFAULT_SSH_PORT = 22;
const MIN_PORT = 1;
const MAX_PORT = 65535;
const WINDOWS_ABSOLUTE_PATH = /^[A-Za-z]:[\\/]/;
const HOME_PREFIX = "~/";
const HOST_PATTERN = /^[A-Za-z0-9._:-]+$/;
const PORT_PATTERN = /^\d+$/;

export interface ConnectionFormValues {
  name: string;
  host: string;
  port: string;
  username: string;
  startFolder: string;
  authMethod: AuthMethod;
  privateKeyPath: string;
}

export type ConnectionFormField = "host" | "port" | "username" | "startFolder" | "privateKeyPath";

export type ConnectionFormErrors = Partial<Record<ConnectionFormField, string>>;

export const EMPTY_CONNECTION_FORM: ConnectionFormValues = {
  name: "",
  host: "",
  port: String(DEFAULT_SSH_PORT),
  username: "",
  startFolder: "",
  authMethod: "password",
  privateKeyPath: "",
};

export function connectionFormFrom(draft: ConnectionDraft): ConnectionFormValues {
  return {
    name: draft.name,
    host: draft.host,
    port: String(draft.port),
    username: draft.username,
    startFolder: draft.startFolder ?? "",
    authMethod: draft.authMethod,
    privateKeyPath: draft.privateKeyPath ?? "",
  };
}

/** Checks the form in the order the fields appear, so the first error is the one the user meets first. */
export function validateConnectionForm(values: ConnectionFormValues): ConnectionFormErrors {
  const errors: ConnectionFormErrors = {};
  const host = values.host.trim();
  if (host === "" || !HOST_PATTERN.test(host)) errors.host = "Type a server name or address";

  const port = Number(values.port.trim());
  if (!PORT_PATTERN.test(values.port.trim()) || port < MIN_PORT || port > MAX_PORT) {
    errors.port = "Type a port from 1 to 65535";
  }

  if (values.username.trim() === "") errors.username = "Type a username";

  const startFolder = values.startFolder.trim();
  if (startFolder !== "" && !startFolder.startsWith("/")) {
    errors.startFolder = "Type a full path on the server, such as /var/www";
  }

  if (values.authMethod === "key" && !isFullKeyPath(values.privateKeyPath.trim())) {
    errors.privateKeyPath = "Type the full path to the key file, such as /home/me/.ssh/id_ed25519";
  }
  return errors;
}

/** A path in the home folder ("~/...") counts too: it is expanded when the connection is saved. */
function isFullKeyPath(path: string): boolean {
  return path.startsWith("/") || path.startsWith(HOME_PREFIX) || WINDOWS_ABSOLUTE_PATH.test(path);
}

export function hasConnectionFormErrors(errors: ConnectionFormErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** Turns valid form values into the profile sent to the backend. The name defaults to the server. */
export function draftFromForm(values: ConnectionFormValues, id: string | null): ConnectionDraft {
  const host = values.host.trim();
  const startFolder = values.startFolder.trim();
  const usesKey = values.authMethod === "key";
  return {
    id,
    name: values.name.trim() === "" ? host : values.name.trim(),
    host,
    port: Number(values.port.trim()),
    username: values.username.trim(),
    startFolder: startFolder === "" ? null : startFolder,
    authMethod: values.authMethod,
    privateKeyPath: usesKey ? values.privateKeyPath.trim() : null,
  };
}
