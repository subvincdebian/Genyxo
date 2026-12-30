export type Mode = "ask" | "auto";
export type Settings = Readonly<{
  mode: Mode;
  everyTab: boolean;
  keepFocus: boolean;
  notify: boolean;
  closed: readonly string[];
  allowed: readonly string[];
}>;

export const settingsKey = "settings";
export const usual: Settings = {
  mode: "ask",
  everyTab: false,
  keepFocus: false,
  notify: true,
  closed: [],
  allowed: [],
};
const MAX_SITES = 400;

const sites = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .slice(0, MAX_SITES)
    : [];

export function readSettings(value: unknown): Settings {
  const row =
    typeof value === "object" && value !== null
      ? (value as Partial<Record<keyof Settings, unknown>>)
      : {};
  return {
    mode: row.mode === "auto" ? "auto" : "ask",
    everyTab: row.everyTab === true,
    keepFocus: row.keepFocus === true,
    notify: row.notify !== false,
    closed: sites(row.closed),
    allowed: sites(row.allowed),
  };
}

export function siteOf(address: string): string | null {
  const raw = address.trim().toLowerCase();
  if (!raw || /\s/.test(raw)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.replace(/^www\./, "");
    return /^\[|[.]|^localhost$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

export const inside = (site: string, list: readonly string[]) =>
  list.some((item) => site === item || site.endsWith(`.${item}`));

export function open(url: string, closed: readonly string[]): boolean {
  const site = /^https?:/i.test(url) ? siteOf(url) : null;
  return site !== null && !inside(site, closed);
}
