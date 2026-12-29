import type { Repeat } from "../contracts.ts";
import { isRow, text } from "../values.ts";

export type When = Readonly<{ repeat: Repeat; time: string; date: string }>;
export const HEADS_UP = 60_000;
export const LATE = 5 * 60_000;
export const CALM = 8;
const repeats: readonly Repeat[] = [
  "once",
  "daily",
  "weekdays",
  "weekly",
  "monthly",
];
const LOOKED_AHEAD = 400;

export function readWhen(value: unknown): When | null {
  if (!isRow(value)) return null;
  const repeat = repeats.find((item) => item === value.repeat);
  const [time, date] = [text(value.time), text(value.date)];
  return repeat &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(date))
    ? { repeat, time, date }
    : null;
}

export function nextRun(when: When, after: number): number | null {
  const [year, month, day] = when.date.split("-").map(Number);
  const [hour, minute] = when.time.split(":").map(Number);
  const first = new Date(year, month - 1, day, hour, minute);
  if (when.repeat === "once")
    return first.getTime() > after ? first.getTime() : null;
  const from = new Date(
    Math.max(after, new Date(year, month - 1, day).getTime()),
  );
  for (let ahead = 0; ahead < LOOKED_AHEAD; ahead += 1) {
    const at = new Date(
      from.getFullYear(),
      from.getMonth(),
      from.getDate() + ahead,
      hour,
      minute,
    );
    const last = new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate();
    const fits =
      when.repeat === "daily" ||
      (when.repeat === "weekdays" && at.getDay() % 6 !== 0) ||
      (when.repeat === "weekly" && at.getDay() === first.getDay()) ||
      (when.repeat === "monthly" && at.getDate() === Math.min(day, last));
    if (fits && at.getTime() > after) return at.getTime();
  }
  return null;
}

type Timed = Readonly<{ when: When | null; next: number | null }>;

export const scheduled = <T extends Timed>(
  task: T,
  when: When | null,
  now: number,
): T => {
  const next = when && nextRun(when, now);
  return { ...task, when: next ? when : null, next };
};
export const advanced = <T extends Timed>(task: T, now: number): T =>
  scheduled(task, task.when, Math.max(now, task.next ?? 0));

export const comingTask = <T extends Timed>(
  tasks: readonly T[],
  now: number,
): T | null =>
  tasks
    .filter(({ next }) => next !== null && next - HEADS_UP <= now)
    .sort((a, b) => (a.next ?? 0) - (b.next ?? 0))[0] ?? null;
export const isLate = ({ next }: Timed, now: number) =>
  next !== null && now - next > LATE;
