import { isRow, rows, text } from "./values.ts";

export type Visit = Readonly<{ url: string; title: string; at: number }>;
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

const visitsKey = "genyxo.desktop.browser-history.v1";
const iconsKey = "genyxo.desktop.browser-icons.v1";
const KEPT = 400;
const ICONS = 60;
const ICON = 12_000;
const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/?#]|$)/i;
const domain =
  /^(?:[\p{L}\d](?:[\p{L}\d-]*[\p{L}\d])?\.)+\p{L}[\p{L}\d-]+(?=[:/?#]|$)/u;
const numeric = /^\d{1,3}(?:\.\d{1,3}){3}(?=[:/?#]|$)/;

export function webUrl(value: string): string | null {
  const typed = value.trim();
  if (!typed || /\s/.test(typed)) return null;
  const full = /^https?:\/\//i.test(typed);
  if (
    !full &&
    !local.test(typed) &&
    !domain.test(typed) &&
    !numeric.test(typed)
  )
    return null;
  try {
    const url = new URL(
      full
        ? typed
        : `${local.test(typed) || numeric.test(typed) ? "http" : "https"}://${typed}`,
    );
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

export const addressOf = (value: string): string | null =>
  value.trim()
    ? (webUrl(value) ??
      `https://www.google.com/search?q=${encodeURIComponent(value.trim())}`)
    : null;

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const inLetters = (code: string) => {
  try {
    const word = decodeURIComponent(code);
    return /^[\p{L}\p{M}\p{N}]+$/u.test(word) ? word : code;
  } catch {
    return code;
  }
};

export const shownAddress = (url: string) =>
  url === "about:blank"
    ? ""
    : url
        .replace(/^https:\/\/(?:www\.)?/, "")
        .replace(/^([^/?#]+)\/$/, "$1")
        .replace(/(?:%[89a-f][\da-f])+/gi, inLetters);

export const isSafe = (url: string) =>
  url.startsWith("https://") || local.test(url.replace(/^http:\/\//, ""));

function read(storage: Storage): readonly Visit[] {
  try {
    return rows(JSON.parse(storage.getItem(visitsKey) ?? "[]"), (row) => {
      const url = text(row.url);
      return webUrl(url)
        ? { url, title: text(row.title), at: Number(row.at) || 0 }
        : null;
    });
  } catch {
    return [];
  }
}

export const visits = (storage: Storage = localStorage) => read(storage);

export function addVisit(visit: Visit, storage: Storage = localStorage) {
  if (!webUrl(visit.url)) return;
  const list = read(storage);
  const known = list[0]?.url === visit.url;
  storage.setItem(
    visitsKey,
    JSON.stringify([visit, ...(known ? list.slice(1) : list)].slice(0, KEPT)),
  );
}

export function dropVisits(
  url: string | null = null,
  storage: Storage = localStorage,
) {
  storage.setItem(
    visitsKey,
    JSON.stringify(url ? read(storage).filter((item) => item.url !== url) : []),
  );
  if (!url) storage.setItem(iconsKey, "{}");
}

function icons(storage: Storage): Record<string, string> {
  try {
    const value: unknown = JSON.parse(storage.getItem(iconsKey) ?? "{}");
    return isRow(value)
      ? Object.fromEntries(
          Object.entries(value).flatMap(([host, image]) =>
            typeof image === "string" && image.startsWith("data:image/")
              ? [[host, image]]
              : [],
          ),
        )
      : {};
  } catch {
    return {};
  }
}

export const iconOf = (url: string, storage: Storage = localStorage) =>
  icons(storage)[hostOf(url)] ?? null;

export function keepIcon(
  url: string,
  image: string,
  storage: Storage = localStorage,
) {
  const host = hostOf(url);
  if (!host || image.length > ICON) return;
  const { [host]: _old, ...rest } = icons(storage);
  storage.setItem(
    iconsKey,
    JSON.stringify(
      Object.fromEntries(
        [[host, image], ...Object.entries(rest)].slice(0, ICONS),
      ),
    ),
  );
}

export function frequent(list: readonly Visit[], limit = 8): readonly Visit[] {
  const sites = new Map<string, { visit: Visit; count: number }>();
  for (const visit of list) {
    const host = hostOf(visit.url);
    const known = sites.get(host);
    if (known) known.count += 1;
    else sites.set(host, { visit, count: 1 });
  }
  return [...sites.values()]
    .sort((left, right) => right.count - left.count)
    .slice(0, limit)
    .map(({ visit }) => visit);
}

export function suggest(
  list: readonly Visit[],
  typed: string,
  limit = 6,
): readonly Visit[] {
  const wanted = typed.trim().toLowerCase();
  if (!wanted) return [];
  const seen = new Set<string>();
  return list
    .filter((visit) => {
      if (
        seen.has(visit.url) ||
        !`${shownAddress(visit.url)} ${visit.title}`
          .toLowerCase()
          .includes(wanted)
      )
        return false;
      seen.add(visit.url);
      return true;
    })
    .slice(0, limit);
}
