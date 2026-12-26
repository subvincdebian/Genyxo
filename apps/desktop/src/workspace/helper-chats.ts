import { identity, rows } from "./values.ts";

export const helperKey = "genyxo.desktop.helper-chats.v1";

const all = (raw: string | null) => {
  try {
    return rows(JSON.parse(raw ?? "[]"), (row) => {
      const id = identity(row.conversationId);
      return id ? { id, parent: identity(row.parent) } : null;
    });
  } catch {
    return [];
  }
};

export const helperChats = (raw = localStorage.getItem(helperKey)) =>
  new Set(all(raw).map(({ id }) => id));

export const helpersOf = (
  parent: number,
  raw = localStorage.getItem(helperKey),
): readonly number[] =>
  all(raw).flatMap((item) => (item.parent === parent ? [item.id] : []));
