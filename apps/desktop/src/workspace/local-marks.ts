import { useMemo, useSyncExternalStore } from "react";
import type { SidebarLayout } from "./sidebar-layout.ts";
import { isRow, strings } from "./values.ts";

const pinKey = "genyxo.desktop.pinned-folders.v1";
const linkKey = "genyxo.desktop.project-folders.v1";
const viewKey = "genyxo.desktop.library-view.v1";
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};
function save(key: string, value: string) {
  localStorage.setItem(key, value);
  for (const listener of listeners) listener();
}
function parse(value: string | null): unknown {
  try {
    return JSON.parse(value ?? "null");
  } catch {
    return null;
  }
}
const useStored = (key: string) =>
  useSyncExternalStore(subscribe, () => localStorage.getItem(key));

export const readPinnedFolders = (value: string | null) => strings(parse(value));
export const usePinnedFolders = () => readPinnedFolders(useStored(pinKey));
export function pinFolder(id: string, pinned: boolean) {
  const others = readPinnedFolders(localStorage.getItem(pinKey)).filter(
    (item) => item !== id,
  );
  save(pinKey, JSON.stringify(pinned ? [...others, id] : others));
}

export function readLinkedFolder(value: string | null, id: number) {
  const links = parse(value);
  const folder = isRow(links) ? links[String(id)] : null;
  return typeof folder === "string" ? folder : null;
}
export const useLinkedFolder = (id: number) =>
  readLinkedFolder(useStored(linkKey), id);
export function linkFolder(id: number, folder: string | null) {
  const links = parse(localStorage.getItem(linkKey));
  const next = isRow(links) ? { ...links } : {};
  if (folder) next[String(id)] = folder;
  else delete next[String(id)];
  save(linkKey, JSON.stringify(next));
}

export type LibraryLayout = "grid" | "list";
export const useLibraryLayout = (): LibraryLayout =>
  useStored(viewKey) === "list" ? "list" : "grid";
export const setLibraryLayout = (value: LibraryLayout) => save(viewKey, value);

const sidebarKey = "genyxo.desktop.sidebar.v1";
export function readSidebarLayout(value: string | null): SidebarLayout | null {
  const row = parse(value);
  return isRow(row)
    ? { order: strings(row.order), hidden: strings(row.hidden) }
    : null;
}
export function useSidebarLayout() {
  const value = useStored(sidebarKey);
  return useMemo(() => readSidebarLayout(value), [value]);
}
export const keepLayout = (layout: SidebarLayout | null) =>
  save(sidebarKey, JSON.stringify(layout));
