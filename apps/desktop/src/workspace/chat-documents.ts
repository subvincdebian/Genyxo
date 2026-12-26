import { useMemo, useSyncExternalStore } from "react";
import { api } from "./api";
import { encode } from "./attachments";
import { codeApi, CodeFailure } from "./code-api";
import type { Shelf } from "./code-store";
import {
  freshDocuments,
  isDocument,
  isPlain,
  nameFor,
  type KeptFile,
} from "./document-rules";
import { identity, isRow, rows, text } from "./values";

const key = "genyxo.desktop.chat-documents.v1";
const offKey = "genyxo.desktop.documents-local.v1";
const MAX_CHATS = 200;
const MAX_FILES = 60;
const TEXT_LIMIT = 100_000;
const BYTES_LIMIT = 1_400_000;
const listeners = new Set<() => void>();
const none: readonly KeptFile[] = [];
const work = new Map<number, Promise<void>>();

const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

function readAll(raw: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    return isRow(value) ? value : {};
  } catch {
    return {};
  }
}

function filesOf(raw: string | null, chat: number): readonly KeptFile[] {
  const found = rows(readAll(raw)[chat], (row): KeptFile | null => {
    const path = text(row.path);
    const name = text(row.name);
    return path && name
      ? {
          folder: text(row.folder),
          path,
          name,
          library: identity(row.library),
          state:
            row.state === "kept" || row.state === "large" ? row.state : "local",
          changed: Number(row.changed) || 0,
        }
      : null;
  });
  return found.length ? found : none;
}

function put(chat: number, file: KeptFile) {
  const raw = localStorage.getItem(key);
  const files = filesOf(raw, chat).filter(
    (item) => item.folder !== file.folder || item.path !== file.path,
  );
  const { [chat]: _previous, ...others } = readAll(raw);
  localStorage.setItem(
    key,
    JSON.stringify(
      Object.fromEntries([
        ...Object.entries(others).slice(1 - MAX_CHATS),
        [String(chat), [file, ...files].slice(0, MAX_FILES)],
      ]),
    ),
  );
  emit();
}

export const keepsDocuments = () => localStorage.getItem(offKey) !== "1";
export const useKeepsDocuments = () =>
  useSyncExternalStore(subscribe, keepsDocuments);
export function setKeepsDocuments(on: boolean) {
  if (on) localStorage.removeItem(offKey);
  else localStorage.setItem(offKey, "1");
  emit();
}

export function forgetDocuments() {
  localStorage.removeItem(key);
  emit();
}

export function useChatDocuments(chat: number | null): readonly KeptFile[] {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key));
  return useMemo(() => (chat ? filesOf(raw, chat) : none), [chat, raw]);
}

const decode = (data: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0)),
  );

async function keep(
  chat: number,
  folder: string,
  path: string,
  load: () => Promise<Readonly<{ content?: string; data?: string }>>,
) {
  const files = filesOf(localStorage.getItem(key), chat);
  const file: KeptFile = {
    folder,
    path,
    name: nameFor(files, folder, path),
    library: null,
    state: "local",
    changed: Date.now(),
  };
  put(chat, file);
  if (!keepsDocuments()) return;
  try {
    const source = await load();
    const saved = await api.createLibrary({
      conversationId: chat,
      name: file.name,
      type: "document",
      ...source,
    });
    put(chat, { ...file, library: saved.id, state: "kept" });
  } catch (error) {
    if (error instanceof CodeFailure && error.code === "large")
      put(chat, { ...file, state: "large" });
  }
}

function queue(chat: number, job: () => Promise<void>) {
  const next = (work.get(chat) ?? Promise.resolve()).then(job).catch(() => {});
  work.set(chat, next);
  void next.then(() => {
    if (work.get(chat) === next) work.delete(chat);
  });
}

const asSource = (content: string) => {
  if (content.length <= TEXT_LIMIT) return { content };
  const bytes = new TextEncoder().encode(content);
  if (bytes.length > BYTES_LIMIT) throw new CodeFailure("large");
  return { data: encode(bytes) };
};

export const documentShelf: Shelf = {
  wrote: (chat, folder, { path, content, created }) =>
    queue(chat, async () => {
      if (!isDocument(path) || !content.trim()) return;
      const known = filesOf(localStorage.getItem(key), chat).some(
        (file) => file.folder === folder && file.path === path,
      );
      if (created || known)
        await keep(chat, folder, path, async () => asSource(content));
    }),
  ran: (chat, folder, since, command) =>
    queue(chat, async () => {
      const found = await codeApi.documents(folder, since);
      if (!found.length) return;
      const status = await codeApi.status(folder).catch(() => null);
      for (const { path } of freshDocuments(found, status, command))
        await keep(chat, folder, path, async () => {
          const data = await codeApi.document(folder, path);
          return isPlain(path) ? asSource(decode(data)) : { data };
        });
    }),
};
