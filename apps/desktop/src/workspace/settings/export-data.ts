import { api } from "../api";
import { isRow, text, type Row } from "../values";

export const exportParts = [
  "chats",
  "profile",
  "projects",
  "memory",
  "skills",
  "tasks",
  "drafts",
  "files",
  "payments",
] as const;
export type ExportPart = (typeof exportParts)[number];
export type ExportRange = Readonly<{ from?: string; to?: string }>;
export type ExportFormat = "json" | "md";
type Data = Record<string, readonly Row[]>;

const MAX_PAGES = 5_000;

async function whole(
  part: string,
  range: ExportRange,
  tell: (count: number) => void,
  signal: AbortSignal,
) {
  const items: Row[] = [];
  let after: number | null = 0;
  for (let page = 0; after !== null && page < MAX_PAGES; page += 1) {
    signal.throwIfAborted();
    const found: { items: readonly Row[]; next: number | null } =
      await api.exportPart(part, range, after);
    items.push(...found.items);
    tell(found.items.length);
    after = found.next;
  }
  if (after !== null) throw new Error("incomplete");
  return items;
}

export async function collect(
  parts: readonly ExportPart[],
  range: ExportRange,
  tell: (count: number) => void,
  signal: AbortSignal,
): Promise<Data> {
  const data: Data = {};
  let total = 0;
  const add = (count: number) => tell((total += count));
  for (const part of parts) {
    data[part] = await whole(part, range, add, signal);
    if (part === "chats")
      data.messages = await whole("messages", range, add, signal);
  }
  return data;
}

const quote = (value: unknown) =>
  text(value)
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

function chatText(data: Data) {
  const byChat = new Map<number, Row[]>();
  for (const row of data.messages ?? []) {
    const id = Number(row.conversationId);
    const list = byChat.get(id);
    if (list) list.push(row);
    else byChat.set(id, [row]);
  }
  return (data.chats ?? [])
    .map((chat) => {
      const lines = (byChat.get(Number(chat.id)) ?? []).map((row) => {
        const body = text(row.content);
        return row.sender === "user" ? quote(body) : body;
      });
      return [`## ${text(chat.title) || "Chat"}`, ...lines].join("\n\n");
    })
    .join("\n\n---\n\n");
}

const plain = (value: unknown): string =>
  Array.isArray(value)
    ? value.map(plain).join(", ")
    : isRow(value)
      ? JSON.stringify(value)
      : String(value ?? "");

export function render(data: Data, format: ExportFormat): string {
  if (format === "json")
    return JSON.stringify(
      { genyxo: "export", version: 1, createdAt: new Date(), ...data },
      null,
      2,
    );
  const sections = Object.entries(data)
    .filter(([part]) => part !== "chats" && part !== "messages")
    .map(([part, rows]) =>
      [
        `# ${part}`,
        ...rows.map((row) =>
          Object.entries(row)
            .filter(([, value]) => value !== null && value !== "")
            .map(([name, value]) => `- **${name}**: ${plain(value)}`)
            .join("\n"),
        ),
      ].join("\n\n"),
    );
  return [
    ...(data.chats ? [`# chats\n\n${chatText(data)}`] : []),
    ...sections,
  ].join("\n\n");
}
