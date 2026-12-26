import { useSyncExternalStore } from "react";
import { findCodeTheme, type CodeThemeId } from "./code-themes";
import { parseAppearance, type Appearance } from "./appearance";
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from "./notification-settings";

const KEY = "genyxo.personal.v1";
export type Span = Readonly<{
  id: string;
  start: string;
  end: string;
  days: number;
}>;
export type SavedTheme = Readonly<{
  id: string;
  name: string;
  appearance: Appearance;
}>;
export type PersonalSettings = Readonly<{
  breakMinutes: number;
  quietBreaks: boolean;
  quietNotices: boolean;
  spans: readonly Span[];
  loud: readonly NotificationCategory[];
  themes: readonly SavedTheme[];
  schedule: Readonly<{ on: boolean; light: string; dark: string }>;
  lowCredits: number;
  codeTheme: CodeThemeId;
}>;

export const BREAK_MINUTES = [0, 15, 30, 45, 60, 120] as const;
export const LOW_CREDITS = [0, 5, 10, 25, 50] as const;
export const MAX_SPANS = 6;
export const MAX_THEMES = 30;
export const NIGHT: Span = {
  id: "night",
  start: "22:00",
  end: "08:00",
  days: 127,
};
export const PERSONAL_DEFAULTS: PersonalSettings = {
  breakMinutes: 0,
  quietBreaks: false,
  quietNotices: false,
  spans: [NIGHT],
  loud: ["security"],
  themes: [],
  schedule: { on: false, light: "08:00", dark: "20:00" },
  lowCredits: 10,
  codeTheme: "github",
};

const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isTime = (value: unknown): value is string =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const rows = (value: unknown) =>
  Array.isArray(value) ? value.filter(isRow) : null;
const minuteOf = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const minuteNow = (date: Date) => date.getHours() * 60 + date.getMinutes();

export function readPersonal(raw: unknown): PersonalSettings {
  const row = isRow(raw) ? raw : {};
  const first = PERSONAL_DEFAULTS;
  const schedule = isRow(row.schedule) ? row.schedule : {};
  const spans = rows(row.spans);
  return {
    breakMinutes:
      BREAK_MINUTES.find((minutes) => minutes === row.breakMinutes) ??
      first.breakMinutes,
    quietBreaks: row.quietBreaks === true,
    quietNotices: row.quietNotices === true,
    spans: spans
      ? spans.slice(0, MAX_SPANS).flatMap((span, index) =>
          isTime(span.start) && isTime(span.end)
            ? [
                {
                  id: typeof span.id === "string" ? span.id : String(index),
                  start: span.start,
                  end: span.end,
                  days: Number(span.days) & 127,
                },
              ]
            : [],
        )
      : first.spans,
    loud: Array.isArray(row.loud)
      ? NOTIFICATION_CATEGORIES.map(({ id }) => id).filter((id) =>
          (row.loud as unknown[]).includes(id),
        )
      : first.loud,
    themes: (rows(row.themes) ?? []).slice(0, MAX_THEMES).flatMap((theme) =>
      typeof theme.id === "string" && typeof theme.name === "string"
        ? [
            {
              id: theme.id,
              name: theme.name.slice(0, 60),
              appearance: parseAppearance(theme.appearance),
            },
          ]
        : [],
    ),
    schedule: {
      on: schedule.on === true,
      light: isTime(schedule.light) ? schedule.light : first.schedule.light,
      dark: isTime(schedule.dark) ? schedule.dark : first.schedule.dark,
    },
    lowCredits:
      LOW_CREDITS.find((mark) => mark === row.lowCredits) ?? first.lowCredits,
    codeTheme: findCodeTheme(String(row.codeTheme)).id,
  };
}

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};
let cache: Readonly<{ raw: string | null; value: PersonalSettings }> | null =
  null;
export function personalSettings(): PersonalSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!cache || cache.raw !== raw)
      cache = { raw, value: readPersonal(JSON.parse(raw ?? "null")) };
    return cache.value;
  } catch {
    return PERSONAL_DEFAULTS;
  }
}
export const usePersonal = () =>
  useSyncExternalStore(subscribe, personalSettings, () => PERSONAL_DEFAULTS);
export function changePersonal(patch: Partial<PersonalSettings>): boolean {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(readPersonal({ ...personalSettings(), ...patch })),
    );
  } catch {
    return false;
  }
  for (const listener of listeners) listener();
  if (patch.schedule) document.dispatchEvent(new Event("genyxo:theme"));
  return true;
}

export function withinSpans(spans: readonly Span[], date: Date) {
  const now = minuteNow(date);
  const day = date.getDay();
  return spans.some((span) => {
    const start = minuteOf(span.start);
    const end = minuteOf(span.end);
    const on = (value: number) => Boolean(span.days & (1 << value));
    if (start === end) return on(day);
    return start < end
      ? on(day) && now >= start && now < end
      : (on(day) && now >= start) || (on((day + 6) % 7) && now < end);
  });
}
export const isQuiet = (category: string, date = new Date()) => {
  const { quietNotices, loud, spans } = personalSettings();
  return (
    quietNotices &&
    !loud.some((id) => id === category) &&
    withinSpans(spans, date)
  );
};
export function scheduledTone(
  { light, dark }: Readonly<{ light: string; dark: string }>,
  date: Date,
): "light" | "dark" {
  const now = minuteNow(date);
  const from = minuteOf(light);
  const until = minuteOf(dark);
  const day =
    from < until ? now >= from && now < until : now >= from || now < until;
  return day ? "light" : "dark";
}
