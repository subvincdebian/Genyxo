/** Device-local wall-clock policy. Only fixed settings are stored, never activity. */
export const FOCUS_KEY = "genyxo.desktop.wellbeing.v1";
export const intervals = [0, 15, 30, 45, 60, 120] as const;
export type FocusSettings = {
  minutes: number;
  quiet: boolean;
  start: string;
  end: string;
  /** Bit n is JS local weekday n, Sunday = 0. An overnight span belongs to its start day. */
  days: number;
};
export const focusDefaults: FocusSettings = {
  minutes: 0,
  quiet: false,
  start: "22:00",
  end: "07:00",
  days: 127,
};
const time = (s: unknown): s is string =>
  typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export function decodeFocus(raw: string | null): FocusSettings {
  if (raw === null || raw.length > 512) return { ...focusDefaults };
  try {
    const p = JSON.parse(raw);
    if (
      p?.version === 1 &&
      intervals.some((v) => v === p.minutes) &&
      typeof p.quiet === "boolean" &&
      time(p.start) &&
      time(p.end) &&
      Number.isInteger(p.days) &&
      p.days >= 0 &&
      p.days <= 127
    )
      return {
        minutes: p.minutes,
        quiet: p.quiet,
        start: p.start,
        end: p.end,
        days: p.days,
      };
  } catch {
    /* Malformed preferences never turn reminders on. */
  }
  return { ...focusDefaults };
}
export function encodeFocus(p: FocusSettings) {
  return JSON.stringify({
    version: 1,
    minutes: p.minutes,
    quiet: p.quiet,
    start: p.start,
    end: p.end,
    days: p.days,
  });
}
const minute = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
export function quietAt(p: FocusSettings, date: Date) {
  if (!p.quiet) return false;
  const n = date.getHours() * 60 + date.getMinutes();
  const start = minute(p.start),
    end = minute(p.end),
    day = date.getDay();
  const selected = (d: number) => Boolean(p.days & (1 << d));
  if (start === end) return selected(day); // Whole calendar day.
  return start < end
    ? selected(day) && n >= start && n < end
    : (selected(day) && n >= start) || (selected((day + 6) % 7) && n < end);
}
export type FocusClock = { last: number | null; elapsed: number };
export const newClock = (): FocusClock => ({ last: null, elapsed: 0 });
/** A clock jump, sleeping machine or background window starts a new period.
 * No catchup notifications. This counter only lives in the primary renderer. */
export function tickFocus(
  clock: FocusClock,
  p: FocusSettings,
  now: number,
  visible: boolean,
) {
  if (!visible || !p.minutes || quietAt(p, new Date(now))) {
    clock.last = null;
    clock.elapsed = 0;
    return false;
  }
  const gap = clock.last === null ? 0 : now - clock.last;
  clock.last = now;
  clock.elapsed = gap < 0 || gap > 15000 ? 0 : clock.elapsed + gap;
  if (clock.elapsed < p.minutes * 60000) return false;
  clock.elapsed = 0;
  return true;
}
