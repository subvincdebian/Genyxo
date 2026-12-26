import type { RemoteNotice } from "../account-records";
import { identity, isRow, text } from "../values.ts";

export type Reminder = Readonly<{
  key: string;
  title: string;
  text: string;
  failed: boolean;
  conversation: number | null;
  scheduled: boolean;
  at: number;
}>;
const store = "genyxo.desktop.pet-reminders.v1";
const KEPT = 8;

export function readReminders(raw: string | null): readonly Reminder[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(list)
      ? list.filter(isRow).flatMap((row) => {
          const key = text(row.key);
          return key && typeof row.at === "number"
            ? [
                {
                  key,
                  title: text(row.title),
                  text: text(row.text),
                  failed: row.failed === true,
                  conversation: identity(row.conversation) ?? null,
                  scheduled: row.scheduled === true,
                  at: row.at,
                },
              ]
            : [];
        })
      : [];
  } catch {
    return [];
  }
}
export const loadReminders = () => readReminders(localStorage.getItem(store));
export const keepReminders = (list: readonly Reminder[]) =>
  localStorage.setItem(store, JSON.stringify(list.slice(-KEPT)));

export const withReminder = (
  list: readonly Reminder[],
  next: Reminder,
): readonly Reminder[] => [
  ...list.filter(({ key }) => key !== next.key).slice(1 - KEPT),
  next,
];
export const snoozed = (
  list: readonly Reminder[],
  key: string,
  at: number,
): readonly Reminder[] =>
  list.map((item) => (item.key === key ? { ...item, at } : item));
export const dueReminder = (list: readonly Reminder[], now: number) =>
  list.find(({ at }) => at <= now) ?? null;

export const fromNotice = (notice: RemoteNotice, now: number): Reminder => ({
  key: `notice-${notice.id}`,
  title: notice.name,
  text: notice.message,
  failed: notice.failed,
  conversation: null,
  scheduled: notice.kind === "scheduled",
  at: now,
});
