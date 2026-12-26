/** Non-sensitive allowlisted presentation state only. No drafts, IDs or account data on disk. */
export const choices = {
  theme: ["dark", "light", "system"],
  font: ["inter", "system", "serif"],
  response: ["inherit", "serif", "mono"],
  width: ["standard", "narrow", "wide"],
  zoom: ["100", "90", "110", "125", "150", "200"],
  popups: ["auto", "keep"],
  dynamic: ["on", "off"],
  scroll: ["on", "off"],
  single: ["on", "off"],
  motion: ["system", "reduced", "full"],
  contrast: ["system", "high", "standard"],
  codeFont: ["monospace", "consolas", "menlo"],
  codeSize: ["13", "14", "16", "18"],
  lightCode: ["genyxo", "paper", "solar"],
  darkCode: ["genyxo", "midnight", "graphite"],
} as const;
export type Key = keyof typeof choices;
export type Appearance = Record<Key, string>;
export const defaults = Object.fromEntries(
  Object.entries(choices).map(([k, v]) => [k, v[0]]),
) as Appearance;
export const langs = ["en", "uk", "es", "de", "fr", "ru"] as const;
export type Lang = (typeof langs)[number];
export type Text = (en: string, ru: string) => string;
export const sendKeys = [
  "enter",
  "ctrl-enter",
  "shift-enter",
  "alt-enter",
  "off",
] as const;
export type SendKey = (typeof sendKeys)[number];
export function readSendKey(value: unknown): SendKey {
  return sendKeys.includes(value as SendKey) ? (value as SendKey) : "enter";
}
export function isSendShortcut(
  event: {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    isComposing: boolean;
  },
  binding: SendKey,
) {
  if (event.key !== "Enter" || event.isComposing || binding === "off")
    return false;
  const { altKey: alt, shiftKey: shift, ctrlKey, metaKey } = event;
  const mod = ctrlKey || metaKey;
  return binding === "enter"
    ? !alt && !shift && !mod
    : binding === "ctrl-enter"
      ? mod && !alt && !shift
      : binding === "shift-enter"
        ? shift && !alt && !mod
        : alt && !shift && !mod;
}
export function validateAppearance(raw: unknown): Appearance {
  const record =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    Object.entries(choices).map(([k, allowed]) => {
      const v = record[k];
      return [
        k,
        typeof v === "string" && (allowed as readonly string[]).includes(v)
          ? v
          : allowed[0],
      ];
    }),
  ) as Appearance;
}
const storageKey = "genyxo.desktop.appearance.v1";
const BASE = "en";
export function readLang(value: unknown, base: unknown = BASE): Lang {
  const lang = langs.find((id) => id === value) ?? BASE;
  return lang === "ru" && base !== BASE ? BASE : lang;
}
export function readPreferences(): {
  appearance: Appearance;
  lang: Lang;
  sendKey: SendKey;
} {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return {
      appearance: validateAppearance(v?.appearance),
      lang: readLang(v?.lang, v?.base ?? null),
      sendKey: readSendKey(v?.sendKey),
    };
  } catch {
    return { appearance: { ...defaults }, lang: BASE, sendKey: "enter" };
  }
}
export function savePreferences(
  appearance: Appearance,
  lang: Lang,
  sendKey: SendKey,
) {
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        appearance: validateAppearance(appearance),
        lang,
        base: BASE,
        sendKey: readSendKey(sendKey),
      }),
    );
    return true;
  } catch {
    return false;
  }
}
export function present(a: Appearance) {
  Object.entries(a).forEach(([k, v]) =>
    document.documentElement.setAttribute("data-" + k.toLowerCase(), v),
  );
}
