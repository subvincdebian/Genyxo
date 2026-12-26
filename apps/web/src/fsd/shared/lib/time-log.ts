import { useSyncExternalStore } from "react";

const KEY = "genyxo.time.v1";
const LONGEST = 400;
export type TimeDay = Readonly<{ seconds: number; breaks: number }>;
export type TimeLog = Readonly<{
  on: boolean;
  days: Readonly<Record<string, TimeDay>>;
}>;
const empty: TimeLog = { on: true, days: {} };
const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown, most: number) =>
  Math.min(most, Math.max(0, Math.round(Number(value)) || 0));

export const localDay = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
export function daysBetween(from: string, to: string): readonly string[] {
  const days: string[] = [];
  const date = new Date(`${from}T00:00:00`);
  while (days.length <= 366) {
    const day = localDay(date);
    if (!(day <= to)) break;
    days.push(day);
    date.setDate(date.getDate() + 1);
  }
  return days;
}
export function readTimeLog(raw: string | null): TimeLog {
  try {
    const row: unknown = JSON.parse(raw ?? "null");
    if (!isRow(row)) return empty;
    return {
      on: row.on !== false,
      days: Object.fromEntries(
        Object.entries(isRow(row.days) ? row.days : {})
          .filter(
            ([day, value]) => /^\d{4}-\d\d-\d\d$/.test(day) && isRow(value),
          )
          .sort(([left], [right]) => left.localeCompare(right))
          .slice(-LONGEST)
          .map(([day, value]) => {
            const { seconds, breaks } = value as Record<string, unknown>;
            return [
              day,
              { seconds: count(seconds, 86_400), breaks: count(breaks, 999) },
            ];
          }),
      ),
    };
  } catch {
    return empty;
  }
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
let cache: Readonly<{ raw: string | null; log: TimeLog }> | null = null;
function current() {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return empty;
  }
  if (!cache || cache.raw !== raw) cache = { raw, log: readTimeLog(raw) };
  return cache.log;
}
function save(log: TimeLog) {
  try {
    localStorage.setItem(KEY, JSON.stringify(log));
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}
export const useTimeLog = () =>
  useSyncExternalStore(subscribe, current, () => empty);
export function addTime(date: Date, seconds: number, breaks = 0) {
  const log = current();
  if (!log.on) return;
  const day = localDay(date);
  const before = log.days[day] ?? { seconds: 0, breaks: 0 };
  save({
    ...log,
    days: {
      ...log.days,
      [day]: {
        seconds: before.seconds + seconds,
        breaks: before.breaks + breaks,
      },
    },
  });
}
export const keepTime = (on: boolean) => save({ ...current(), on });
export const clearTime = () => save({ on: current().on, days: {} });
