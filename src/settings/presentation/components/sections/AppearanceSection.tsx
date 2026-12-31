import { useSettings } from "../../context/SettingsContext";
import { ThemePicker } from "../ThemePicker";

export function AppearanceSection() {
  const theme = useSettings((state) => state.settings.appearance.theme);
  const update = useSettings((state) => state.update);

  return (
    <ThemePicker
      label="Theme"
      description="Choose how Fithuner looks. Applies as soon as you pick it."
      value={theme}
      onChange={(nextTheme) => void update({ appearance: { theme: nextTheme } })}
    />
  );
}
