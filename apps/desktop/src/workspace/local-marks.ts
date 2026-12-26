import { useMemo, useSyncExternalStore } from "react";
import { readListView, type ListView } from "./chat-list.ts";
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

export const readPinnedFolders = (value: string | null) =>
  strings(parse(value));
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
export const linkedFolder = (id: number) =>
  readLinkedFolder(localStorage.getItem(linkKey), id);
export function linkFolder(id: number, folder: string | null) {
  const links = parse(localStorage.getItem(linkKey));
  const next = isRow(links) ? { ...links } : {};
  if (folder) next[String(id)] = folder;
  else delete next[String(id)];
  save(linkKey, JSON.stringify(next));
}

const partsKey = "genyxo.desktop.project-parts.v1";
export function readParts(value: string | null, id: string) {
  const links = parse(value);
  return isRow(links) ? strings(links[id]).filter((part) => part !== id) : [];
}
export function useParts(id: string | null): readonly string[] {
  const value = useStored(partsKey);
  return useMemo(() => (id ? readParts(value, id) : []), [id, value]);
}
export function keepParts(id: string, parts: readonly string[]) {
  const links = parse(localStorage.getItem(partsKey));
  const next = isRow(links) ? { ...links } : {};
  if (parts.length) next[id] = [...new Set(parts)].slice(0, 5);
  else delete next[id];
  save(partsKey, JSON.stringify(next));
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

const activityKey = "genyxo.desktop.activity.v1";
const activityFoldedKey = "genyxo.desktop.activity-folded.v1";
export function useActivityLayout() {
  const value = useStored(activityKey);
  return useMemo(() => readSidebarLayout(value), [value]);
}
export const keepActivityLayout = (layout: SidebarLayout) =>
  save(activityKey, JSON.stringify(layout));
export function useActivityFolded(): ReadonlySet<string> {
  const value = useStored(activityFoldedKey);
  return useMemo(() => new Set(strings(parse(value))), [value]);
}
export const keepActivityFolded = (ids: Iterable<string>) =>
  save(activityFoldedKey, JSON.stringify([...ids]));

const listKey = "genyxo.desktop.chat-list.v1";
export function useListView(): ListView {
  const value = useStored(listKey);
  return useMemo(() => readListView(parse(value)), [value]);
}
export const keepListView = (view: ListView) =>
  save(listKey, JSON.stringify(view));

const foldedKey = "genyxo.desktop.folded-groups.v1";
export function useFolded(): ReadonlySet<string> {
  const value = useStored(foldedKey);
  return useMemo(() => new Set(strings(parse(value))), [value]);
}
export const keepFolded = (ids: Iterable<string>) =>
  save(foldedKey, JSON.stringify([...ids]));
