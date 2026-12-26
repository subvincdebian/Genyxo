import { useSyncExternalStore, type RefObject } from "react";
import type { CodeProject, CodeStatus } from "./code-api";

const key = "genyxo.desktop.code-project.v1";
const listeners = new Set<() => void>();
let opened: CodeProject | null = null;
let shown: string | null = null;

export const shownTask = () => shown;
export const setShownTask = (key: string) => {
  shown = key;
};

export const savedProject = () => localStorage.getItem(key);
export const saveProject = (id: string) => localStorage.setItem(key, id);
export const openedProject = () => opened;
export function onOpenedProject(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function setOpenedProject(project: CodeProject | null) {
  if (project === opened) return;
  opened = project;
  if (!project) localStorage.removeItem(key);
  for (const listener of listeners) listener();
}

export type Work = Readonly<{
  chatKey: string;
  project: CodeProject | null;
  parts: readonly CodeProject[];
  projects: readonly CodeProject[];
  status: CodeStatus | null;
  act: RefObject<
    Readonly<{
      open: () => void;
      add: () => void;
      parts: (parts: readonly CodeProject[]) => void;
      forget: (project: CodeProject) => void;
      project: (project: CodeProject) => void;
      switched: () => void;
    }>
  >;
}>;
let work: Work | null = null;
const workers = new Set<() => void>();
const subscribe = (listener: () => void) => {
  workers.add(listener);
  return () => {
    workers.delete(listener);
  };
};
export function setWork(next: Work | null) {
  work = next;
  for (const listener of workers) listener();
}
export const useWork = () => useSyncExternalStore(subscribe, () => work);
