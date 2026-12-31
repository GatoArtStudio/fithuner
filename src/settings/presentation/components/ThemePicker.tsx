import { useId } from "react";
import type { ThemePreference } from "../../domain/entities/app-settings";
import { Icon } from "../../../shared/icons/Icon";
import styles from "./ThemePicker.module.css";

interface ThemeOption {
  value: ThemePreference;
  label: string;
}

interface ThemeGroup {
  label: string;
  options: ThemeOption[];
}

const THEME_GROUPS: ThemeGroup[] = [
  { label: "System", options: [{ value: "system", label: "Follow system" }] },
  {
    label: "Light themes",
    options: [
      { value: "light", label: "Light" },
      { value: "catppuccinLatte", label: "Catppuccin Latte" },
      { value: "solarizedLight", label: "Solarized Light" },
    ],
  },
  {
    label: "Dark themes",
    options: [
      { value: "dark", label: "Dark" },
      { value: "black", label: "Black" },
      { value: "nord", label: "Nord" },
      { value: "dracula", label: "Dracula" },
      { value: "catppuccinMocha", label: "Catppuccin Mocha" },
      { value: "tokyoNight", label: "Tokyo Night" },
      { value: "gruvboxDark", label: "Gruvbox Dark" },
    ],
  },
];

interface ThemePickerProps {
  label: string;
  description: string;
  value: ThemePreference;
  onChange: (theme: ThemePreference) => void;
}

export function ThemePicker({ label, description, value, onChange }: ThemePickerProps) {
  const titleId = useId();
  const groupName = useId();

  return (
    <div className={styles.picker}>
      <div className={styles.heading}>
        <span id={titleId} className={styles.label}>
          {label}
        </span>
        <span className={styles.description}>{description}</span>
      </div>
      <div role="radiogroup" aria-labelledby={titleId} className={styles.groups}>
        {THEME_GROUPS.map((group) => (
          <ThemeGroupSection
            key={group.label}
            group={group}
            groupName={groupName}
            selected={value}
            onSelect={onChange}
          />
        ))}
      </div>
    </div>
  );
}

interface ThemeGroupSectionProps {
  group: ThemeGroup;
  groupName: string;
  selected: ThemePreference;
  onSelect: (theme: ThemePreference) => void;
}

function ThemeGroupSection({ group, groupName, selected, onSelect }: ThemeGroupSectionProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className={styles.group}>
      <h3 id={headingId} className={styles.groupTitle}>
        {group.label}
      </h3>
      <div className={styles.grid}>
        {group.options.map((option) => (
          <ThemeCard
            key={option.value}
            option={option}
            name={groupName}
            checked={selected === option.value}
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  );
}

interface ThemeCardProps {
  option: ThemeOption;
  name: string;
  checked: boolean;
  onSelect: (theme: ThemePreference) => void;
}

function ThemeCard({ option, name, checked, onSelect }: ThemeCardProps) {
  return (
    <label className={styles.option}>
      <input
        type="radio"
        name={name}
        value={option.value}
        checked={checked}
        className={styles.input}
        onChange={() => onSelect(option.value)}
      />
      <span className={styles.card}>
        <ThemeSample theme={option.value} />
        <span className={styles.footer}>
          <span className={styles.name}>{option.label}</span>
          <span className={styles.mark}>{checked && <Icon name="check" size={12} />}</span>
        </span>
      </span>
    </label>
  );
}

function ThemeSample({ theme }: { theme: ThemePreference }) {
  if (theme === "system") {
    return (
      <span className={styles.sample} aria-hidden="true">
        <span className={styles.layer} data-theme="light">
          <SampleLayout />
        </span>
        <span className={`${styles.layer} ${styles.darkHalf}`} data-theme="dark">
          <SampleLayout />
        </span>
      </span>
    );
  }

  return (
    <span className={styles.sample} aria-hidden="true">
      <span className={styles.layer} data-theme={theme}>
        <SampleLayout />
      </span>
    </span>
  );
}

function SampleLayout() {
  return (
    <span className={styles.layout}>
      <span className={styles.strip}>
        <span className={styles.accentBar} />
        <span className={styles.stripBar} />
        <span className={styles.stripBar} />
      </span>
      <span className={styles.rows}>
        <span className={styles.line} />
        <span className={`${styles.row} ${styles.selectedRow}`}>
          <span className={styles.selectedLine} />
        </span>
        <span className={styles.row}>
          <span className={styles.line} />
        </span>
        <span className={styles.row}>
          <span className={styles.line} />
        </span>
      </span>
    </span>
  );
}
