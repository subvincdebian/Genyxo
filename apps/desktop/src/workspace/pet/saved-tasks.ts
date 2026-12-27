import { useSyncExternalStore } from "react";
import { isRow, strings, text } from "../values.ts";
import type { HandMode } from "./control.ts";
import { readWhen, type When } from "./task-schedule.ts";

export type SavedTask = Readonly<{
  id: string;
  name: string;
  message: string;
  mode: HandMode;
  plan: readonly string[];
  taught?: boolean;
  when: When | null;
  next: number | null;
}>;
export const savedTasksKey = "genyxo.desktop.pet-tasks.v1";
const KEPT = 30;
const NAME = 60;

export function readSavedTasks(raw: string | null): readonly SavedTask[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(list)
      ? list.filter(isRow).flatMap((row) => {
          const [id, message] = [text(row.id), text(row.message)];
          const when = readWhen(row.when);
          return id && message
            ? [
                {
                  id,
                  message,
                  name: text(row.name) || taskName(message),
                  mode: row.mode === "show" ? "show" : "do",
                  plan: strings(row.plan),
                  ...(row.taught === true ? { taught: true } : {}),
                  when,
                  next: when && typeof row.next === "number" ? row.next : null,
                } as const,
              ]
            : [];
        })
      : [];
  } catch {
    return [];
  }
}

export function taskName(message: string): string {
  const line = message.replace(/\s+/g, " ").trim();
  return line.length > NAME ? `${line.slice(0, NAME - 1).trimEnd()}…` : line;
}

export const sameTask = (
  a: Pick<SavedTask, "message" | "mode">,
  b: Pick<SavedTask, "message" | "mode">,
) => a.message === b.message && a.mode === b.mode;

export const withSavedTask = (
  list: readonly SavedTask[],
  task: SavedTask,
): readonly SavedTask[] =>
  [task, ...list.filter((item) => !sameTask(item, task))].slice(0, KEPT);

const listeners = new Set<() => void>();
let raw: string | null = null;
let list: readonly SavedTask[] = [];
const current = () => {
  const now = localStorage.getItem(savedTasksKey);
  if (now !== raw) {
    raw = now;
    list = readSavedTasks(now);
  }
  return list;
};
const subscribe = (listener: () => void) => {
  const follow = (event: StorageEvent) => {
    if (event.key === savedTasksKey || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", follow);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", follow);
  };
};
export const useSavedTasks = () => useSyncExternalStore(subscribe, current);
export function changeSavedTasks(
  change: (list: readonly SavedTask[]) => readonly SavedTask[],
) {
  localStorage.setItem(savedTasksKey, JSON.stringify(change(current())));
  for (const listener of listeners) listener();
}
