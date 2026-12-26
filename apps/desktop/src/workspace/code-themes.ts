import { readableColor } from "@/shared/lib/appearance";

type Colors = readonly [
  string: string,
  keyword: string,
  number: string,
  fn: string,
  type: string,
  property: string,
];
const names = [
  "--string",
  "--keyword",
  "--number",
  "--function",
  "--type",
  "--property",
] as const;
const palettes: Readonly<
  Record<string, Readonly<{ light: Colors; dark: Colors }>>
> = {
  github: {
    light: ["#0a3069", "#cf222e", "#0550ae", "#8250df", "#953800", "#0550ae"],
    dark: ["#a5d6ff", "#ff7b72", "#79c0ff", "#d2a8ff", "#ffa657", "#79c0ff"],
  },
  one: {
    light: ["#50a14f", "#a626a4", "#986801", "#4078f2", "#c18401", "#e45649"],
    dark: ["#98c379", "#c678dd", "#d19a66", "#61afef", "#e5c07b", "#e06c75"],
  },
  solarized: {
    light: ["#2aa198", "#859900", "#d33682", "#268bd2", "#b58900", "#cb4b16"],
    dark: ["#2aa198", "#859900", "#d33682", "#268bd2", "#b58900", "#cb4b16"],
  },
  dracula: {
    light: ["#846e15", "#a3144d", "#644ac9", "#14710a", "#036a96", "#a34d14"],
    dark: ["#f1fa8c", "#ff79c6", "#bd93f9", "#50fa7b", "#8be9fd", "#ffb86c"],
  },
  nord: {
    light: ["#5c7a43", "#4c6a96", "#8a5a83", "#2f7285", "#3a7d7a", "#a14f58"],
    dark: ["#a3be8c", "#81a1c1", "#b48ead", "#88c0d0", "#8fbcbb", "#d08770"],
  },
  mono: {
    light: ["#4a4a48", "#1b1b1a", "#4a4a48", "#1b1b1a", "#1b1b1a", "#4a4a48"],
    dark: ["#b9b9b7", "#f2f2f0", "#b9b9b7", "#f2f2f0", "#f2f2f0", "#b9b9b7"],
  },
};

export function codeColors(
  id: string,
  tone: "light" | "dark",
  background: string,
): Readonly<Record<(typeof names)[number], string>> {
  const colors = palettes[id]?.[tone];
  return Object.fromEntries(
    names.map((name, index) => [
      name,
      colors ? readableColor(colors[index], background, 4.5) : "",
    ]),
  ) as Record<(typeof names)[number], string>;
}
