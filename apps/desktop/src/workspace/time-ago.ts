const HOUR = 60;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;

export function timeAgo(
  date: Date,
  now: Date,
  locale: string,
  fresh: string,
): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return fresh;
  const words = new Intl.RelativeTimeFormat(locale);
  if (minutes < HOUR) return words.format(-minutes, "minute");
  if (minutes < DAY) return words.format(-Math.floor(minutes / HOUR), "hour");
  if (minutes < MONTH) return words.format(-Math.floor(minutes / DAY), "day");
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}
