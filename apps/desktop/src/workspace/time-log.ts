import { useSyncExternalStore } from "react";
import { count, isRow } from "./values.ts";

const key = "genyxo.desktop.time.v1";
const LONGEST = 400;
export type TimeDay = Readonly<{ seconds: number; breaks: number }>;
export type TimeLog = Readonly<{
  on: boolean;
  days: Readonly<Record<string, TimeDay>>;
}>;
const empty: TimeLog = { on: true, days: {} };

export const dayKey = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
export const dayOf = (value: string) => new Date(`${value}T00:00:00`);
export function daysBetween(from: string, to: string): readonly string[] {
  const days: string[] = [];
  const date = dayOf(from);
  while (days.length <= 366) {
    const day = dayKey(date);
    if (day > to) break;
    days.push(day);
    date.setDate(date.getDate() + 1);
  }
  return days;
}
export function readTimeLog(raw: string | null): TimeLog {
  try {
    const row: unknown = JSON.parse(raw ?? "null");
    if (!isRow(row)) return empty;
    const days = isRow(row.days) ? Object.entries(row.days) : [];
    return {
      on: row.on !== false,
      days: Object.fromEntries(
        days
          .filter(
            ([day, value]) => /^\d{4}-\d\d-\d\d$/.test(day) && isRow(value),
          )
          .sort(([left], [right]) => left.localeCompare(right))
          .slice(-LONGEST)
          .map(([day, value]) => {
            const { seconds, breaks } = isRow(value) ? value : {};
            return [
              day,
              {
                seconds: Math.min(86_400, Math.max(0, count(seconds))),
                breaks: Math.max(0, count(breaks)),
              },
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
const raw = () => localStorage.getItem(key);
let cache: Readonly<{ raw: string | null; log: TimeLog }> | null = null;
function current() {
  const now = raw();
  if (cache?.raw !== now || !cache) cache = { raw: now, log: readTimeLog(now) };
  return cache.log;
}
function save(log: TimeLog) {
  try {
    localStorage.setItem(key, JSON.stringify(log));
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}
export const useTimeLog = () => useSyncExternalStore(subscribe, current);

function add(date: Date, seconds: number, breaks: number) {
  const log = current();
  if (!log.on) return;
  const day = dayKey(date);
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
export const addActive = (seconds: number, date: Date) => add(date, seconds, 0);
export const addBreak = (date: Date) => add(date, 0, 1);
export const keepTime = (on: boolean) => save({ ...current(), on });
export const clearTime = () => save({ on: current().on, days: {} });
