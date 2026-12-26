import type { View } from "./app-context";
import type { Conversation } from "./contracts";
import { identity, isRow, text } from "./values.ts";

const key = "genyxo.desktop.handoff.v1";
const pages = ["projects", "library", "scheduled", "plugins"] as const;

export type Handoff = Readonly<{
  to: string;
  code: boolean;
  conversation: Pick<Conversation, "id" | "title" | "projectId"> | null;
  view: Exclude<View, { page: "chat" | "code" }> | null;
  draft: string;
  settings?: "pets" | null;
}>;

export function readHandoff(raw: string | null, label: string): Handoff | null {
  if (!raw) return null;
  try {
    const row: unknown = JSON.parse(raw);
    if (!isRow(row) || row.to !== label) return null;
    const talk = isRow(row.conversation) ? row.conversation : null;
    const talkId = talk && identity(talk.id);
    const view = isRow(row.view) ? row.view : null;
    const viewId = view && identity(view.id);
    const page = pages.find((item) => item === view?.page);
    return {
      to: label,
      code: row.code === true,
      conversation:
        talk && talkId
          ? {
              id: talkId,
              title: text(talk.title),
              projectId: identity(talk.projectId) ?? null,
            }
          : null,
      view: page
        ? { page }
        : view?.page === "project" && viewId
          ? { page: "project", id: viewId }
          : null,
      draft: text(row.draft),
      ...(row.settings === "pets" ? { settings: "pets" as const } : {}),
    };
  } catch {
    return null;
  }
}

export const leaveHandoff = (value: Handoff) =>
  localStorage.setItem(key, JSON.stringify(value));
export const dropHandoff = () => localStorage.removeItem(key);
export function takeHandoff(label: string): Handoff | null {
  const value = readHandoff(localStorage.getItem(key), label);
  if (value) dropHandoff();
  return value;
}
