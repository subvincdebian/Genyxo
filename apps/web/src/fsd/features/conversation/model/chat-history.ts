import { useConversationStore, type ChatMessageItem } from "./conversation-store";

type HistoryRow = { id: number; content: string; sender: "user" | "bot"; model?: string; createdAt?: string; type?: string; files?: { name: string; mime_type?: string }[] | null };

const PAGE = 60;
const running = new Map<string, Promise<void>>();

const toMessage = (row: HistoryRow): ChatMessageItem => ({
  id: String(row.id),
  role: row.sender === "user" ? "user" : "assistant",
  content: row.content || "",
  model: row.model,
  createdAt: row.createdAt,
  files: row.files?.map((file) => file.name),
});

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
