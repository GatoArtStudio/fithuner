import { describe, expect, it } from "vitest";
import { connectionNameOf, serverAddressOf } from "./connection-labels";

describe("connectionNameOf", () => {
  it("never shows the internal id of a connection that is gone", () => {
    expect(connectionNameOf([], "07e81734-b5f9-4d1b-bb23-e8a824e75adf")).toBe("Unknown server");
  });
});

describe("serverAddressOf", () => {
  it("shows the port only when it is not the default one", () => {
    expect(serverAddressOf({ host: "nas.local", port: 22 })).toBe("nas.local");
    expect(serverAddressOf({ host: "nas.local", port: 2222 })).toBe("nas.local:2222");
  });
});
