import type { TurnFile, TurnRequest } from "./api.ts";
import {
  noMarks,
  type FailureCode,
  type Marks,
  type StoredFile,
  type StoredMessage,
} from "./contracts.ts";
import { readContext, type ContextUsage } from "./context-usage.ts";
import {
  chatTitle,
  count,
  identity,
  isRow,
  maybe,
  strings,
  text,
  type Row,
} from "./values.ts";

export type MessageStatus =
  "done" | "waiting" | "streaming" | "stopped" | "failed";
export const COMPACTING = "Summarizing earlier messages";
export type Message = Readonly<{
  key: string;
  id: number | null;
  role: "user" | "assistant";
  text: string;
  files: readonly StoredFile[];
  model: string | null;
  status: MessageStatus;
  step: string | null;
  thought: string;
  sources: readonly string[];
  suggestions: readonly string[];
  activity: readonly string[];
  at: string | null;
  error: Readonly<{ code: FailureCode; detail: string | null }> | null;
}>;
export type Chat = Readonly<{
  key: string;
  conversationId: number | null;
  projectId: number | null;
  title: string;
  messages: readonly Message[];
  load: "idle" | "loading" | "ready" | "failed";
  hasMore: boolean;
  active: string | null;
  stopping: boolean;
  request: TurnRequest | null;
  context: ContextUsage | null;
  marks: Marks;
}>;

export const emptyChat = (
  key: string,
  input: Partial<Pick<Chat, "conversationId" | "projectId" | "title">> = {},
): Chat => ({
  key,
  conversationId: input.conversationId ?? null,
  projectId: input.projectId ?? null,
  title: input.title ?? "",
  messages: [],
  load: input.conversationId ? "idle" : "ready",
  hasMore: false,
  active: null,
  stopping: false,
  request: null,
  context: null,
  marks: noMarks,
});

const blank = {
  id: null,
  files: [],
  model: null,
  step: null,
  thought: "",
  sources: [],
  suggestions: [],
  activity: [],
  at: null,
  error: null,
} as const;

export const fromStored = (row: StoredMessage): Message => ({
  ...blank,
  key: `m${row.id}`,
  id: row.id,
  role: row.role,
  text: row.content,
  files: row.files,
  model: row.model,
  sources: row.sources ?? [],
  activity: row.activity ?? [],
  at: row.createdAt || null,
  status: "done",
});

export const storedFiles = (
  files: readonly TurnFile[] | undefined,
): readonly StoredFile[] =>
  (files ?? []).map((file) => ({ name: file.name, mimeType: file.mime_type }));

export function beginTurn(chat: Chat, request: TurnRequest): Chat {
  const id = request.clientRequestId;
  const kept = chat.messages.filter(
    (message) => message.key !== `u${id}` && message.key !== `a${id}`,
  );
  return {
    ...chat,
    active: id,
    stopping: false,
    request,
    messages: [
      ...kept,
      {
        ...blank,
        key: `u${id}`,
        role: "user",
        text: request.message,
        files: storedFiles(request.files),
        at: new Date().toISOString(),
        status: "done",
      },
      {
        ...blank,
        key: `a${id}`,
        role: "assistant",
        text: "",
        model: request.model,
        status: "waiting",
      },
    ],
  };
}

export function dropFailedTurn(chat: Chat): Chat {
  const id = chat.request?.clientRequestId;
  return id
    ? {
        ...chat,
        messages: chat.messages.filter(
          (message) => message.key !== `u${id}` && message.key !== `a${id}`,
        ),
      }
    : chat;
}

function patchAnswer(
  chat: Chat,
  id: string,
  patch: (message: Message) => Message,
): Chat {
  return {
    ...chat,
    messages: chat.messages.map((message) =>
      message.key === `a${id}` ? patch(message) : message,
    ),
  };
}

export function failTurn(
  chat: Chat,
  id: string,
  code: FailureCode,
  detail: string | null,
): Chat {
  if (chat.active !== id) return chat;
  return {
    ...patchAnswer(chat, id, (message) => ({
      ...message,
      status: chat.stopping ? "stopped" : "failed",
      step: null,
      error: chat.stopping ? null : { code, detail },
    })),
    active: null,
    stopping: false,
  };
}

export function applyEvent(chat: Chat, id: string, event: Row): Chat {
  if (chat.active !== id) return chat;
  if (typeof event.error === "string")
    return failTurn(
      event.conversationId === null ? { ...chat, conversationId: null } : chat,
      id,
      "server",
      event.error,
    );
  if (typeof event.token === "string") {
    const token = event.token;
    return patchAnswer(chat, id, (message) => ({
      ...message,
      text: message.text + token,
      status: "streaming",
      step: null,
    }));
  }
  switch (event.status) {
    case "conversation":
      return {
        ...chat,
        conversationId: identity(event.conversationId) ?? chat.conversationId,
        title:
          chat.title ||
          chatTitle(event.conversationTitle) ||
          (chat.messages.find((message) => message.role === "user")?.text ?? "")
            .trim()
            .slice(0, 60),
      };
    case "activity":
      return patchAnswer(chat, id, (message) => ({
        ...message,
        step: maybe(event.step),
        activity:
          typeof event.step === "string" &&
          !message.activity.includes(event.step)
            ? [...message.activity, event.step]
            : message.activity,
        sources: strings(event.sources).length
          ? strings(event.sources)
          : message.sources,
      }));
    case "context":
      return { ...chat, context: readContext(event.context) ?? chat.context };
    case "plugins":
      return {
        ...chat,
        marks: { ...chat.marks, plugins: strings(event.plugins) },
      };
    case "thought":
      return patchAnswer(chat, id, (message) => ({
        ...message,
        thought: message.thought + text(event.text),
      }));
    case "route": {
      const route = isRow(event.route) ? event.route : {};
      return patchAnswer(chat, id, (message) => ({
        ...message,
        model: maybe(route.model) ?? message.model,
      }));
    }
    case "next":
      return patchAnswer(chat, id, (message) => ({
        ...message,
        suggestions: strings(event.suggestions).slice(0, 3),
      }));
    case "done":
      return {
        ...patchAnswer(chat, id, (message) => ({
          ...message,
          id: identity(event.messageId),
          at: new Date().toISOString(),
          status: "done",
          step: null,
        })),
        active: null,
        stopping: false,
      };
    case "stopped":
      return {
        ...patchAnswer(chat, id, (message) => ({
          ...message,
          status: "stopped",
          step: null,
        })),
        active: null,
        stopping: false,
      };
    default:
      return chat;
  }
}

export const creditBalance = (event: Row): number | null =>
  event.status === "done" && typeof event.creditBalance === "number"
    ? count(event.creditBalance)
    : null;

export const canReplay = (code: FailureCode) =>
  code === "interrupted" || code === "offline";
