import { readPlan, readRoute, readSources } from "./answer-meta";
import { useConversationStore, type ChatMessageItem, type MessageFile } from "./conversation-store";
import { cleanSuggestions, withoutNext } from "./next";
import { reasoningFromHistory, splitThinking } from "./thinking";

type HistoryFile = { name: string; mime_type?: string; data?: string };
type HistoryRow = {
  id: number;
  content: string;
  sender: "user" | "bot";
  model?: string;
  createdAt?: string;
  type?: string;
  files?: HistoryFile[] | null;
  activity?: string[] | null;
  sources?: string[] | null;
  alternativeToMessageId?: number | null;
  meta?: { route?: unknown; plan?: unknown; next?: unknown; factCheck?: unknown; rating?: unknown } | null;
};

const PAGE = 60;
const running = new Map<string, Promise<void>>();

const toFile = ({ name, mime_type: mime, data }: HistoryFile): MessageFile => ({
  name,
  mime,
  ...(mime?.startsWith("image/") && data ? { src: data.startsWith("data:") ? data : `data:${mime};base64,${data}` } : {}),
});

function toMessage(row: HistoryRow): ChatMessageItem {
  const base = { id: String(row.id), model: row.model, createdAt: row.createdAt, files: row.files?.map(toFile) };
  if (row.sender === "user") return { ...base, role: "user", content: row.content || "" };
  const { answer, thinking } = splitThinking(withoutNext(row.content || ""));
  const reasoning = reasoningFromHistory(row.meta, row.activity);
  const rating = row.meta?.rating;
  return {
    ...base,
    role: "assistant",
    content: answer,
    reasoning: thinking && !reasoning?.thoughts ? { steps: [], firstTokenMs: null, totalMs: null, live: false, startedAt: null, ...reasoning, thoughts: thinking } : (reasoning ?? undefined),
    alternativeTo: row.alternativeToMessageId ? String(row.alternativeToMessageId) : undefined,
    route: readRoute(row.meta?.route),
    plan: readPlan(row.meta?.plan),
    sources: readSources(row.sources),
    next: cleanSuggestions(row.meta?.next),
    factCheck: row.meta?.factCheck ?? undefined,
    rated: rating === "like" || rating === "dislike" ? rating : undefined,
  };
}

async function page(id: string, before?: string) {
  let token: string | null = null;
  try { token = localStorage.getItem("authToken"); } catch { token = null; }
  const response = await fetch(`/api/chat/history/${encodeURIComponent(id)}?limit=${PAGE}${before ? `&before=${before}` : ""}`, { credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!response.ok) throw new Error(`History ${response.status}`);
  const rows = (await response.json()) as HistoryRow[];
  const header = response.headers.get("X-Has-More");
  return { messages: rows.map(toMessage), hasMore: header ? header === "1" : rows.length >= PAGE };
}

const isStreaming = (id: string) => (useConversationStore.getState().messagesByConversation[id] ?? []).some((message) => message.isStreaming);

export function loadChat(id: string, { force = false }: { force?: boolean } = {}): Promise<void> {
  const store = useConversationStore.getState();
  const state = store.historyByConversation[id];
  if (isStreaming(id) || (!force && state?.status === "ready")) return Promise.resolve();
  const active = running.get(id);
  if (active) return active;
  if (state?.status !== "ready") store.setHistory(id, { status: "loading", hasMore: false });
  const request = page(id).then(
    ({ messages, hasMore }) => {
      if (isStreaming(id)) return;
      useConversationStore.getState().setMessages(id, messages);
      useConversationStore.getState().setHistory(id, { status: "ready", hasMore });
    },
    () => {
      if (useConversationStore.getState().historyByConversation[id]?.status !== "ready") useConversationStore.getState().setHistory(id, { status: "error", hasMore: false });
    },
  ).finally(() => { running.delete(id); });
  running.set(id, request);
  return request;
}

export async function loadOlder(id: string): Promise<void> {
  const oldest = useConversationStore.getState().messagesByConversation[id]?.find((message) => /^\d+$/.test(message.id));
  if (!oldest || running.has(`${id}:older`)) return;
  const request = page(id, oldest.id).then(({ messages, hasMore }) => {
    const store = useConversationStore.getState();
    const current = store.messagesByConversation[id] ?? [];
    const known = new Set(current.map((message) => message.id));
    store.setMessages(id, [...messages.filter((message) => !known.has(message.id)), ...current]);
    store.setHistory(id, { status: "ready", hasMore });
  }).finally(() => { running.delete(`${id}:older`); });
  running.set(`${id}:older`, request);
  return request;
}
