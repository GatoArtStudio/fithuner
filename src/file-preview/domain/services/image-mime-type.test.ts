import { describe, expect, it } from "vitest";
import { imageMimeTypeOf } from "./image-mime-type";

describe("imageMimeTypeOf", () => {
  it.each([
    ["photo.PNG", "image/png"],
    ["photo.jpeg", "image/jpeg"],
    ["logo.svg", "image/svg+xml"],
    ["icon.ico", "image/x-icon"],
  ])("gives %s the type %s", (name, type) => {
    expect(imageMimeTypeOf(name)).toBe(type);
  });

  it("falls back to a generic binary type", () => {
    expect(imageMimeTypeOf("mystery")).toBe("application/octet-stream");
  });
});
