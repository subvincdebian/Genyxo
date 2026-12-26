export const CODE_THEMES = [
  {
    id: "github",
    label: "GitHub",
    light: "github-light-default",
    dark: "github-dark-default",
  },
  { id: "one", label: "One", light: "one-light", dark: "one-dark-pro" },
  {
    id: "catppuccin",
    label: "Catppuccin",
    light: "catppuccin-latte",
    dark: "catppuccin-mocha",
  },
  {
    id: "solarized",
    label: "Solarized",
    light: "solarized-light",
    dark: "solarized-dark",
  },
  {
    id: "vitesse",
    label: "Vitesse",
    light: "vitesse-light",
    dark: "vitesse-dark",
  },
  {
    id: "rose-pine",
    label: "Rosé Pine",
    light: "rose-pine-dawn",
    dark: "rose-pine",
  },
] as const;
export type CodeThemeId = (typeof CODE_THEMES)[number]["id"];
export const findCodeTheme = (id: string) =>
  CODE_THEMES.find((theme) => theme.id === id) ?? CODE_THEMES[0];
