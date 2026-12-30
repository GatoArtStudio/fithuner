import { describe, expect, it } from "vitest";
import {
  EMPTY_CONNECTION_FORM,
  draftFromForm,
  hasConnectionFormErrors,
  validateConnectionForm,
  type ConnectionFormValues,
} from "./connection-form";

const VALID: ConnectionFormValues = {
  ...EMPTY_CONNECTION_FORM,
  host: "web.example",
  username: "ana",
};

describe("validateConnectionForm", () => {
  it("accepts a complete password connection", () => {
    expect(validateConnectionForm(VALID)).toEqual({});
  });

  it("asks for a server, a port and a username", () => {
    const errors = validateConnectionForm({ ...EMPTY_CONNECTION_FORM });
    expect(errors.host).toBe("Type a server name or address");
    expect(errors.username).toBe("Type a username");
    expect(errors.port).toBeUndefined();
  });

  it.each(["0", "65536", "22.5", "ssh", "-1"])("rejects the port %j", (port) => {
    expect(validateConnectionForm({ ...VALID, port }).port).toBe("Type a port from 1 to 65535");
  });

  it.each(["1", "22", "65535"])("accepts the port %j", (port) => {
    expect(validateConnectionForm({ ...VALID, port }).port).toBeUndefined();
  });

  it("rejects a start folder that is not a full path on the server", () => {
    expect(validateConnectionForm({ ...VALID, startFolder: "~/www" }).startFolder).toBe(
      "Type a full path on the server, such as /var/www",
    );
    expect(validateConnectionForm({ ...VALID, startFolder: "var/www" }).startFolder).toBeDefined();
  });

  it("leaves the start folder optional", () => {
    expect(validateConnectionForm({ ...VALID, startFolder: "  " })).toEqual({});
  });

  it("needs an absolute key file only for the SSH key method", () => {
    expect(validateConnectionForm({ ...VALID, authMethod: "key", privateKeyPath: "keys/id" }).privateKeyPath).toBeDefined();
    expect(validateConnectionForm({ ...VALID, authMethod: "key", privateKeyPath: "/home/ana/.ssh/id_ed25519" })).toEqual({});
    expect(validateConnectionForm({ ...VALID, authMethod: "key", privateKeyPath: "C:\\keys\\id" })).toEqual({});
    expect(validateConnectionForm({ ...VALID, authMethod: "key", privateKeyPath: "~/.ssh/id_ed25519" })).toEqual({});
    expect(validateConnectionForm({ ...VALID, authMethod: "agent", privateKeyPath: "" })).toEqual({});
  });

  it("rejects a host with spaces", () => {
    expect(validateConnectionForm({ ...VALID, host: "web example" }).host).toBeDefined();
  });

  it("reports whether there are errors", () => {
    expect(hasConnectionFormErrors({})).toBe(false);
    expect(hasConnectionFormErrors({ host: "x" })).toBe(true);
  });
});

describe("draftFromForm", () => {
  it("names the connection after the server when the name is empty", () => {
    expect(draftFromForm({ ...VALID, host: " web.example " }, null).name).toBe("web.example");
  });

  it("keeps a typed name and trims the values", () => {
    const draft = draftFromForm({ ...VALID, name: " Blog ", port: " 2222 ", username: " ana " }, "abc");
    expect(draft).toMatchObject({ id: "abc", name: "Blog", port: 2222, username: "ana" });
  });

  it("turns empty optional fields into null and drops the key file unless the key method is used", () => {
    const draft = draftFromForm({ ...VALID, startFolder: "", privateKeyPath: "/keys/id" }, null);
    expect(draft.startFolder).toBeNull();
    expect(draft.privateKeyPath).toBeNull();
  });

  it("keeps the key file for the SSH key method", () => {
    const draft = draftFromForm({ ...VALID, authMethod: "key", privateKeyPath: " /keys/id " }, null);
    expect(draft.privateKeyPath).toBe("/keys/id");
  });
});
