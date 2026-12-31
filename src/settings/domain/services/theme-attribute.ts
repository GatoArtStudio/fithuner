import type { ThemePreference } from "../entities/app-settings";

export function themeAttribute(preference: ThemePreference): Exclude<ThemePreference, "system"> | null {
  return preference === "system" ? null : preference;
}
