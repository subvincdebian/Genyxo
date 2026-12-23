import type { CodeProject } from "./code-api";

const key = "genyxo.desktop.code-project.v1";
const listeners = new Set<() => void>();
let opened: CodeProject | null = null;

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
