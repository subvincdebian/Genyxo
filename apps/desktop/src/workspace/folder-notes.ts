import { useMemo, useSyncExternalStore } from "react";
import { identity, isRow, maybe, rows, text } from "./values.ts";

export type Note = Readonly<{ id: number; text: string }>;
export type FolderNotes = Readonly<{
  enabled: boolean;
  own: string;
  notes: readonly Note[];
}>;

export const MAX_NOTES = 40;
export const MAX_NOTE = 400;
export const MAX_OWN = 4_000;
const key = "genyxo.desktop.folder-notes.v1";
const blank: FolderNotes = { enabled: true, own: "", notes: [] };
const listeners = new Set<() => void>();

export const tidyNote = (value: string) =>
  value.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);

function parse(raw: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    return isRow(value) ? value : {};
  } catch {
    return {};
  }
}

export function readFolderNotes(
  raw: string | null,
  folder: string,
): FolderNotes {
  const row = parse(raw)[folder];
  if (!isRow(row)) return blank;
  return {
    enabled: row.enabled !== false,
    own: text(row.own).slice(0, MAX_OWN),
    notes: rows(row.notes, (item) => {
      const id = identity(item.id);
      const value = maybe(item.text);
      return id && value ? { id, text: tidyNote(value) } : null;
    }).slice(0, MAX_NOTES),
  };
}

export function writeFolderNotes(
  raw: string | null,
  folder: string,
  next: FolderNotes,
): string {
  const all = { ...parse(raw) };
  if (next.enabled && !next.own && !next.notes.length) delete all[folder];
  else all[folder] = next;
  return JSON.stringify(all);
}

export function withNote(now: FolderNotes, value: string): FolderNotes | null {
  const note = tidyNote(value);
  if (!note || now.notes.length >= MAX_NOTES) return null;
  if (now.notes.some((item) => item.text.toLowerCase() === note.toLowerCase()))
    return now;
  const id = Math.max(0, ...now.notes.map((item) => item.id)) + 1;
  return { ...now, notes: [...now.notes, { id, text: note }] };
}

export const folderNotes = (folder: string) =>
  readFolderNotes(localStorage.getItem(key), folder);

export function saveFolderNotes(folder: string, patch: Partial<FolderNotes>) {
  localStorage.setItem(
    key,
    writeFolderNotes(localStorage.getItem(key), folder, {
      ...folderNotes(folder),
      ...patch,
    }),
  );
  for (const listener of listeners) listener();
}

export function addFolderNote(folder: string, value: string): boolean {
  const next = withNote(folderNotes(folder), value);
  if (next) saveFolderNotes(folder, next);
  return next !== null;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

export function useFolderNotes(folder: string | null): FolderNotes {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key));
  return useMemo(
    () => (folder ? readFolderNotes(raw, folder) : blank),
    [folder, raw],
  );
}
