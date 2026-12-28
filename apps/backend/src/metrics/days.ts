import { BadRequestException } from "@nestjs/common";

export const DAY_MS = 86_400_000;
export const MAX_DAYS = 400;

export const dayOf = (date: Date | number) =>
  new Date(date).toISOString().slice(0, 10);

export const dayStart = (day: string) => new Date(`${day}T00:00:00.000Z`);

export const shiftDay = (day: string, days: number) =>
  dayOf(dayStart(day).getTime() + days * DAY_MS);

export function daysBetween(from: string, to: string) {
  const days: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.push(day);
  return days;
}

export interface Period {
  from: string;
  to: string;
  days: number;
  previousFrom: string;
  previousTo: string;
}

const isDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(dayStart(value).getTime()) &&
  dayOf(dayStart(value)) === value;

export function readPeriod(
  input: { from?: string; to?: string; days?: number },
  now = Date.now(),
): Period {
  const today = dayOf(now);
  const length = Math.min(Math.max(Math.round(input.days ?? 28), 1), MAX_DAYS);
  const to = input.to ?? today;
  const from = input.from ?? shiftDay(to, 1 - length);
  if (!isDay(from) || !isDay(to) || from > to)
    throw new BadRequestException("Choose a valid period.");
  const last = to > today ? today : to;
  const days =
    Math.round((dayStart(last).getTime() - dayStart(from).getTime()) / DAY_MS) +
    1;
  if (days < 1 || days > MAX_DAYS)
    throw new BadRequestException("Choose a period of up to 400 days.");
  return {
    from,
    to: last,
    days,
    previousFrom: shiftDay(from, -days),
    previousTo: shiftDay(from, -1),
  };
}
