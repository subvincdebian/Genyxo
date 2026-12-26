import { useEffect, useSyncExternalStore } from "react";
import { codeApi, type CodeTask } from "./code-api";

const none: readonly CodeTask[] = [];
const listeners = new Set<() => void>();
const endings = new Set<(task: CodeTask) => void>();
let tasks: readonly CodeTask[] = none;
let timer: ReturnType<typeof setTimeout> | undefined;
let asking = false;
let again = false;

const same = (left: CodeTask, right: CodeTask | undefined) =>
  right?.id === left.id &&
  right.finishedAt === left.finishedAt &&
  right.stopped === left.stopped;

export const isRunning = (task: CodeTask) => task.finishedAt === null;

export async function refreshTasks() {
  clearTimeout(timer);
  if (asking) {
    again = true;
    return;
  }
  asking = true;
  const next = await codeApi.tasks().catch(() => none);
  asking = false;
  const ended = next.filter(
    (task) =>
      !isRunning(task) &&
      !task.stopped &&
      tasks.some((item) => item.id === task.id && isRunning(item)),
  );
  if (
    next.length !== tasks.length ||
    !next.every((task, index) => same(task, tasks[index]))
  ) {
    tasks = next;
    for (const listener of listeners) listener();
  }
  for (const task of ended) for (const tell of endings) tell(task);
  if (again) {
    again = false;
    return refreshTasks();
  }
  if (tasks.some(isRunning))
    timer = setTimeout(() => void refreshTasks(), 1_000);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useTasks(): readonly CodeTask[] {
  useEffect(() => {
    void refreshTasks();
  }, []);
  return useSyncExternalStore(subscribe, () => tasks);
}

export function useTaskEnding(tell: (task: CodeTask) => void) {
  useEffect(() => {
    endings.add(tell);
    return () => {
      endings.delete(tell);
    };
  }, [tell]);
}
