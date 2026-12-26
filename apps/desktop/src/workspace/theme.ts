import { flushSync } from "react-dom";
import {
  contrastRatio,
  defaultAppearance as siteDefaults,
  mixColor,
  parseAppearance,
  presets as sitePresets,
  readableColor,
  type Appearance,
  type Palette,
} from "@/shared/lib/appearance";
import { exportTheme, importTheme } from "@/shared/lib/theme-codec";
import { codeColors } from "./code-themes";
import { loadFont, stackOf } from "./fonts";
import { ownSettings, scheduledTone } from "./own-settings";

export type Theme = Appearance;
export type { Palette };
export type Tone = "light" | "dark";
export type Mode = "system" | Tone;

const storageKey = "genyxo.desktop.theme.v1";
const before: Readonly<Record<Tone, Palette>> = {
  dark: {
    preset: "Genyxo",
    accent: "#6fd0bb",
    background: "#161616",
    foreground: "#ececec",
  },
  light: {
    preset: "Genyxo",
    accent: "#0f766a",
    background: "#ffffff",
    foreground: "#1b1b1a",
  },
};
const own: Readonly<Record<Tone, Palette>> = {
  dark: {
    preset: "Genyxo",
    accent: "#5ee0c4",
    background: "#0c0d0d",
    foreground: "#f3f5f4",
  },
  light: {
    preset: "Genyxo",
    accent: "#16806c",
    background: "#fbfcfb",
    foreground: "#101614",
  },
};
export const presetNames: readonly string[] = Object.keys(sitePresets);

export function presetPalette(name: string, tone: Tone): Palette {
  const preset = sitePresets[name];
  if (name === "Genyxo" || !preset) return own[tone];
  return {
    preset: name,
    accent: preset.accent,
    background: preset[tone],
    foreground: tone === "light" ? "#171c1a" : "#f3f5f4",
  };
}

const sameColors = (left: Palette, right: Palette) =>
  (["accent", "background", "foreground"] as const).every(
    (key) => left[key].toLowerCase() === right[key].toLowerCase(),
  );
const localPalette = (palette: Palette, tone: Tone): Palette =>
  palette.preset === "Genyxo" &&
  (sameColors(palette, siteDefaults[tone]) || sameColors(palette, before[tone]))
    ? { ...palette, ...own[tone] }
    : palette;
export const readThemeValue = (raw: unknown): Theme => {
  const parsed = parseAppearance(raw);
  return {
    ...parsed,
    light: localPalette(parsed.light, "light"),
    dark: localPalette(parsed.dark, "dark"),
  };
};
export const defaultTheme = readThemeValue(null);

export function readTheme(): Theme {
  try {
    return readThemeValue(
      JSON.parse(localStorage.getItem(storageKey) ?? "null"),
    );
  } catch {
    return defaultTheme;
  }
}
export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(theme));
  } catch {
    return;
  }
}

export const copyableTheme = (theme: Theme, tone: Tone, mode: Mode) =>
  exportTheme(theme, tone, { mode });
export function pastedTheme(source: string, current: Theme) {
  const { appearance, mode, variant } = importTheme(source, current);
  return {
    theme: readThemeValue({
      ...appearance,
      uiFont: current.uiFont,
      replyFont: current.replyFont,
    }),
    mode: mode ?? variant,
  };
}

export function toneOf(mode: string): Tone {
  if (mode === "light" || mode === "dark") return mode;
  const { schedule } = ownSettings();
  if (schedule.on) return scheduledTone(schedule, new Date());
  return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}
const looksLight = (background: string) =>
  contrastRatio("#000000", background) > contrastRatio("#ffffff", background);
const see = (color: string, percent: number) =>
  `color-mix(in srgb, ${color} ${percent}%, transparent)`;

export function themeColors(
  palette: Palette,
  contrast: number,
): Readonly<Record<string, string>> {
  const tone = looksLight(palette.background) ? "light" : "dark";
  if (
    contrast === defaultTheme.contrast &&
    sameColors(palette, own[tone]) &&
    !palette.semanticColors
  )
    return {};
  const { background } = palette;
  const ink = readableColor(palette.foreground, background, 4.5);
  const layer = (share: number) => {
    const mixed = mixColor(background, ink, share);
    return contrastRatio(ink, mixed) >= 4.5 ? mixed : background;
  };
  const float = layer(tone === "light" ? 0.985 : 0.92);
  const quiet = (share: number) =>
    readableColor(mixColor(ink, background, share), layer(0.92), 4.5);
  const added = readableColor(
    palette.semanticColors?.diffAdded ??
      (tone === "light" ? "#14693d" : "#8fdcb4"),
    background,
    4.5,
  );
  const removed = readableColor(
    palette.semanticColors?.diffRemoved ??
      (tone === "light" ? "#a02c2c" : "#f0a19b"),
    background,
    4.5,
  );
  const line = 5 + contrast * 0.05;
  return {
    "--bg": background,
    "--side": mixColor(background, "#000000", tone === "light" ? 0.965 : 0.8),
    "--raised": layer(0.95),
    "--float": float,
    "--ink": ink,
    "--soft": quiet((62 + contrast * 0.16) / 100),
    "--muted": quiet((45 + contrast * 0.18) / 100),
    "--line": see(ink, line),
    "--line-strong": see(ink, line * 2),
    "--hover": see(ink, 5),
    "--press": see(ink, 9),
    "--accent": readableColor(palette.accent, background, 4.5),
    "--mint": palette.accent,
    "--on-mint":
      contrastRatio("#04120e", palette.accent) >= 4.5 ? "#04120e" : "#ffffff",
    "--glow": see(palette.accent, 15),
    "--tip": ink,
    "--on-tip": background,
    "--danger": readableColor(
      tone === "light" ? "#b3352b" : "#f08a80",
      background,
      4.5,
    ),
    "--add": see(added, 14),
    "--add-ink": added,
    "--remove": see(removed, 14),
    "--remove-ink": removed,
  };
}

const themed = Object.keys(themeColors({ ...own.dark, accent: "#ffffff" }, 0));

export function applyTheme(theme: Theme, mode: string) {
  const root = document.documentElement;
  const palette = theme[toneOf(mode)];
  root.dataset.theme = looksLight(palette.background) ? "light" : "dark";
  root.dataset.diff = theme.diff;
  const values = themeColors(palette, theme.contrast);
  for (const name of themed) {
    const value = values[name];
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  }
  root.style.setProperty("--code-scale", String(theme.codeSize / 13));
  const { codeFont, codeLight, codeDark } = ownSettings();
  const light = root.dataset.theme === "light";
  const colors = codeColors(
    light ? codeLight : codeDark,
    light ? "light" : "dark",
    palette.background,
  );
  for (const [name, value] of Object.entries(colors))
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  const code = palette.fonts?.code;
  const mono =
    stackOf(codeFont) ||
    (code ? `"${code}", "Cascadia Code", Consolas, monospace` : "");
  if (mono) root.style.setProperty("--mono", mono);
  else root.style.removeProperty("--mono");
  if (codeFont) void loadFont(codeFont).catch(() => {});
  for (const [name, font] of [
    ["--ui-font", theme.uiFont],
    ["--reply-font", theme.replyFont],
  ] as const) {
    const stack = stackOf(font);
    if (stack) root.style.setProperty(name, stack);
    else root.style.removeProperty(name);
    void loadFont(font).catch(() => {});
  }
}

let running: ViewTransition | undefined;
export const calm = () => {
  const { motion } = document.documentElement.dataset;
  return (
    motion === "reduced" ||
    (motion !== "full" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches)
  );
};

export function revealTheme(update: () => void, source?: Element | null) {
  running?.skipTransition();
  if (calm()) {
    update();
    return;
  }
  const root = document.documentElement;
  const box = source?.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : innerWidth / 2;
  const y = box ? box.top + box.height / 2 : innerHeight / 3;
  const radius = Math.hypot(
    Math.max(x, innerWidth - x),
    Math.max(y, innerHeight - y),
  );
  root.dataset.shift = "";
  const transition = document.startViewTransition(() => flushSync(update));
  running = transition;
  void transition.ready.then(
    () =>
      root.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${radius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 440,
          easing: "cubic-bezier(0.32, 0.72, 0, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      ),
    () => {},
  );
  const clean = () => {
    if (running !== transition) return;
    running = undefined;
    delete root.dataset.shift;
  };
  void transition.finished.then(clean, clean);
}
