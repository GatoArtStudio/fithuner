import { describe, expect, it } from "vitest";
import themesCss from "./themes.css?raw";
import tokensCss from "./tokens.css?raw";

const READABLE_TEXT = 4.5;
const VISIBLE_CONTROL = 3;
const TEXT_TOKENS = ["color-text", "color-text-muted"];
const SYNTAX_TOKENS = ["syntax-keyword", "syntax-string", "syntax-number", "syntax-function", "syntax-variable"];

type Tokens = Record<string, string>;

const KNOWN_LOW_ON_ACCENT_THEMES = new Set(["light"]);
const SYSTEM_DARK_BLOCK = /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\) \{([^}]*)\}/;

function parseTokens(body: string): Tokens {
  return Object.fromEntries([...body.matchAll(/--([\w-]+): ([^;]+);/g)].map(([, token, value]) => [token, value]));
}

function readBlocks(css: string): [string, Tokens][] {
  return [...css.matchAll(/\[data-theme="(\w+)"\] \{([^}]*)\}/g)].map(([, name, body]) => [name, parseTokens(body)]);
}

function readThemes(): [string, Tokens][] {
  return [...readBlocks(themesCss), ...readBlocks(tokensCss)];
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
  const [darker, lighter] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

const themes = readThemes();

describe("themes", () => {
  it("finds the themes and gives them all the same tokens", () => {
    const [, firstTokens] = themes[0];

    expect(themes.map(([name]) => name).sort()).toEqual(
      ["black", "catppuccinLatte", "catppuccinMocha", "dark", "dracula", "gruvboxDark", "light", "nord", "solarizedLight", "tokyoNight"],
    );
    for (const [, tokens] of themes) expect(Object.keys(tokens).sort()).toEqual(Object.keys(firstTokens).sort());
  });

  it("keeps the system dark tokens equal to the dark theme", () => {
    const systemDark = parseTokens(SYSTEM_DARK_BLOCK.exec(tokensCss)?.[1] ?? "");
    const dark = themes.find(([name]) => name === "dark")?.[1];

    expect(systemDark).toEqual(dark);
  });

  it.each(themes)("%s keeps text readable", (name, tokens) => {
    const pairs = [
      ...TEXT_TOKENS.flatMap((token) => ["color-background", "color-surface", "color-popover"].map((area) => [token, area])),
      ...SYNTAX_TOKENS.map((token) => [token, "color-background"]),
      ...(KNOWN_LOW_ON_ACCENT_THEMES.has(name) ? [] : [["color-on-accent", "color-accent"]]),
      ["color-danger", "color-background"],
      ["color-danger", "color-danger-surface"],
      ["color-danger", "color-popover"],
    ];
    const unreadable = pairs
      .map(([text, area]) => ({ text, area, ratio: contrast(tokens[text], tokens[area]) }))
      .filter(({ ratio }) => ratio < READABLE_TEXT);

    expect(unreadable).toEqual([]);
  });

  it.each(themes)("%s keeps the accent visible", (_name, tokens) => {
    for (const area of ["color-background", "color-surface", "color-popover"]) {
      expect(contrast(tokens["color-accent"], tokens[area])).toBeGreaterThanOrEqual(VISIBLE_CONTROL);
    }
  });
});
