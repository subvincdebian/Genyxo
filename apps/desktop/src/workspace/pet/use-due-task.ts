import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { changeSavedTasks, useSavedTasks, type SavedTask } from "./saved-tasks";
import { advanced, CALM, comingTask, isLate } from "./task-schedule";

const TICK = 5_000;
const SNOOZE = 10 * 60_000;

export function useDueTask(free: boolean, run: (task: SavedTask) => void) {
  const saved = useSavedTasks();
  const [now, setNow] = useState(() => Date.now());
  const timed = saved.some(({ next }) => next !== null);
  useEffect(() => {
    if (!timed) return;
    const timer = setInterval(() => setNow(Date.now()), TICK);
    return () => clearInterval(timer);
  }, [timed]);
  const task = comingTask(saved, now);
  const late = task !== null && isLate(task, now);
  const change = (id: string, next: (task: SavedTask) => SavedTask) => {
    setNow(Date.now());
    changeSavedTasks((list) =>
      list.map((item) => (item.id === id ? next(item) : item)),
    );
  };
  const start = (item: SavedTask) => {
    change(item.id, (task) => advanced(task, Date.now()));
    run(item);
  };
  const begin = useRef(start);
  useEffect(() => {
    begin.current = start;
  });
  const ready = free && task !== null && !late && (task.next ?? 0) <= now;
  useEffect(() => {
    if (!ready || !task) return;
    let current = true;
    void api.handsCalm().then(
      (calm) => {
        if (current && calm !== null && calm >= CALM) begin.current(task);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [ready, task, now]);
  return {
    task,
    late,
    soon: task !== null && (task.next ?? 0) > now,
    start,
    snooze: (id: string) =>
      change(id, (task) => ({ ...task, next: Date.now() + SNOOZE })),
    skip: (id: string) => change(id, (task) => advanced(task, Date.now())),
  };
}
