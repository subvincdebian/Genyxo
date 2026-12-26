import { useSyncExternalStore } from "react";
import { isRow, text } from "./values.ts";

export const noticeKinds = [
  "responses",
  "asks",
  "tasks",
  "scheduled",
  "support",
  "billing",
  "security",
  "product",
] as const;
export type NoticeKindId = (typeof noticeKinds)[number];
export const localKinds = ["asks", "tasks"] as const;
export type Span = Readonly<{
  id: string;
  start: string;
  end: string;
  days: number;
}>;
export type SavedTheme = Readonly<{ id: string; name: string; theme: unknown }>;
export type OwnSettings = Readonly<{
  codeFont: string;
  codeLight: string;
  codeDark: string;
  schedule: Readonly<{ on: boolean; light: string; dark: string }>;
  themes: readonly SavedTheme[];
  jump: boolean;
  single: boolean;
  suggest: boolean;
  hidden: boolean;
  work: "live" | "open" | "closed";
  prefix: string;
  archive: number;
  lowCredits: number;
  tone: string;
  ownTone: Readonly<{ name: string; data: string }> | null;
  banner: Readonly<Record<(typeof localKinds)[number], boolean>>;
  silent: readonly NoticeKindId[];
  flash: readonly NoticeKindId[];
  quietNotices: boolean;
  quietSpans: readonly Span[];
  loud: readonly NoticeKindId[];
}>;

export const MAX_SPANS = 6;
export const MAX_THEMES = 30;
export const MAX_TONE = 400_000;
export const archiveDays = [0, 7, 30, 90] as const;
export const lowMarks = [0, 5, 10, 25, 50] as const;
export const tones = ["bell", "drop", "wood", "spark", "own"] as const;
export const codeThemes = [
  "genyxo",
  "github",
  "one",
  "solarized",
  "dracula",
  "nord",
  "mono",
] as const;

export const nightSpan: Span = {
  id: "night",
  start: "22:00",
  end: "08:00",
  days: 127,
};
export const ownDefaults: OwnSettings = {
  codeFont: "",
  codeLight: "genyxo",
  codeDark: "genyxo",
  schedule: { on: false, light: "08:00", dark: "20:00" },
  themes: [],
  jump: true,
  single: false,
  suggest: true,
  hidden: false,
  work: "live",
  prefix: "",
  archive: 0,
  lowCredits: 10,
  tone: "bell",
  ownTone: null,
  banner: { asks: true, tasks: true },
  silent: [],
  flash: ["asks"],
  quietNotices: false,
  quietSpans: [nightSpan],
  loud: ["security"],
};

export const isTime = (value: unknown): value is string =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export const cleanPrefix = (value: string) =>
  value
    .trim()
    .replace(/[^\w./-]+/g, "-")
    .replace(/\.{2,}|\/{2,}/g, "")
    .replace(/^[-./]+/, "")
    .slice(0, 40);

const flag = (value: unknown, usual: boolean) =>
  typeof value === "boolean" ? value : usual;
const oneOf = <T>(list: readonly T[], value: unknown, usual: T) =>
  list.includes(value as T) ? (value as T) : usual;
const kinds = (value: unknown, usual: readonly NoticeKindId[]) =>
  Array.isArray(value) ? noticeKinds.filter((id) => value.includes(id)) : usual;

export function readSpans(value: unknown): readonly Span[] | null {
  if (!Array.isArray(value)) return null;
  return value.slice(0, MAX_SPANS).flatMap((item: unknown) => {
    if (!isRow(item) || !isTime(item.start) || !isTime(item.end)) return [];
    const { days } = item;
    return typeof days === "number" &&
      Number.isInteger(days) &&
      days >= 0 &&
      days <= 127
      ? [{ id: text(item.id), start: item.start, end: item.end, days }]
      : [];
  });
}

export function readOwn(raw: unknown): OwnSettings {
  const row = isRow(raw) ? raw : {};
  const usual = ownDefaults;
  const schedule = isRow(row.schedule) ? row.schedule : {};
  const banner = isRow(row.banner) ? row.banner : {};
  const tone = isRow(row.ownTone) ? row.ownTone : {};
  const sound = text(tone.data);
  const ownTone =
    /^data:audio\/[\w.+-]+;base64,[\w+/=]+$/.test(sound) &&
    sound.length <= MAX_TONE
      ? { name: text(tone.name).slice(0, 80), data: sound }
      : null;
  const chosen = oneOf<string>(tones, row.tone, usual.tone);
  return {
    codeFont: text(row.codeFont).slice(0, 60),
    codeLight: oneOf<string>(codeThemes, row.codeLight, usual.codeLight),
    codeDark: oneOf<string>(codeThemes, row.codeDark, usual.codeDark),
    schedule: {
      on: flag(schedule.on, false),
      light: isTime(schedule.light) ? schedule.light : usual.schedule.light,
      dark: isTime(schedule.dark) ? schedule.dark : usual.schedule.dark,
    },
    themes: (Array.isArray(row.themes) ? row.themes : [])
      .slice(0, MAX_THEMES)
      .flatMap((item: unknown) =>
        isRow(item) && text(item.id) && text(item.name) && isRow(item.theme)
          ? [
              {
                id: text(item.id),
                name: text(item.name).slice(0, 60),
                theme: item.theme,
              },
            ]
          : [],
      ),
    jump: flag(row.jump, usual.jump),
    single: flag(row.single, usual.single),
    suggest: flag(row.suggest, usual.suggest),
    hidden: flag(row.hidden, usual.hidden),
    work: oneOf(["live", "open", "closed"] as const, row.work, usual.work),
    prefix: cleanPrefix(text(row.prefix)),
    archive: oneOf<number>(archiveDays, row.archive, usual.archive),
    lowCredits: oneOf<number>(lowMarks, row.lowCredits, usual.lowCredits),
    tone: chosen === "own" && !ownTone ? usual.tone : chosen,
    ownTone,
    banner: {
      asks: flag(banner.asks, usual.banner.asks),
      tasks: flag(banner.tasks, usual.banner.tasks),
    },
    silent: kinds(row.silent, usual.silent),
    flash: kinds(row.flash, usual.flash),
    quietNotices: flag(row.quietNotices, usual.quietNotices),
    quietSpans: readSpans(row.quietSpans) ?? usual.quietSpans,
    loud: kinds(row.loud, usual.loud),
  };
}

const minute = (value: string) =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
export function withinSpans(spans: readonly Span[], date: Date) {
  const now = date.getHours() * 60 + date.getMinutes();
  const today = date.getDay();
  const on = (days: number, day: number) => Boolean(days & (1 << day));
  return spans.some(({ start, end, days }) => {
    const from = minute(start);
    const to = minute(end);
    if (from === to) return on(days, today);
    return from < to
      ? on(days, today) && now >= from && now < to
      : (on(days, today) && now >= from) ||
          (on(days, (today + 6) % 7) && now < to);
  });
}
export const scheduledTone = (
  { light, dark }: OwnSettings["schedule"],
  date: Date,
): "light" | "dark" =>
  light !== dark &&
  withinSpans([{ id: "", start: light, end: dark, days: 127 }], date)
    ? "light"
    : "dark";

export const ownKey = "genyxo.desktop.own.v1";
const listeners = new Set<() => void>();
function load(): OwnSettings {
  try {
    return readOwn(JSON.parse(localStorage.getItem(ownKey) ?? "null"));
  } catch {
    return ownDefaults;
  }
}
let current: OwnSettings | null = null;
export const ownSettings = () => (current ??= load());
const emit = () => {
  for (const listener of listeners) listener();
};
export function onOwn(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function changeOwn(patch: Partial<OwnSettings>): boolean {
  const before = ownSettings();
  current = readOwn({ ...before, ...patch });
  try {
    localStorage.setItem(ownKey, JSON.stringify(current));
  } catch {
    current = before;
    return false;
  }
  emit();
  return true;
}
export const useOwn = () => useSyncExternalStore(onOwn, ownSettings);

if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key !== ownKey && event.key !== null) return;
    current = load();
    emit();
  });
