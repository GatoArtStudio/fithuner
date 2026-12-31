import { describe, expect, it } from "vitest";
import { THEME_PREFERENCES } from "../entities/app-settings";
import { themeAttribute } from "./theme-attribute";

describe("themeAttribute", () => {
  it("has no attribute for the system theme", () => {
    expect(themeAttribute("system")).toBeNull();
  });

  it.each(THEME_PREFERENCES.filter((theme) => theme !== "system"))("uses the theme id %s as the attribute", (theme) => {
    expect(themeAttribute(theme)).toBe(theme);
  });
});
