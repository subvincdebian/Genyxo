import { accountRequest } from "./account";

export const EXPORT_PARTS = [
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
export type ExportPart = (typeof EXPORT_PARTS)[number];
export type ExportRange = Readonly<{ from?: string; to?: string }>;
type Row = Readonly<Record<string, unknown>>;
export type ExportData = Record<string, readonly Row[]>;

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
    const query = new URLSearchParams({ part, after: String(after), ...range });
    const found: { items: readonly Row[]; next: number | null } =
      await accountRequest(`profile/data/export?${query}`, { signal });
    items.push(...found.items);
    tell(found.items.length);
    after = found.next;
  }
  if (after !== null) throw new Error("incomplete");
  return items;
}

export async function collectExport(
  parts: readonly ExportPart[],
  range: ExportRange,
  tell: (count: number) => void,
  signal: AbortSignal,
): Promise<ExportData> {
  const data: ExportData = {};
  let total = 0;
  const add = (count: number) => tell((total += count));
  for (const part of parts) {
    data[part] = await whole(part, range, add, signal);
    if (part === "chats")
      data.messages = await whole("messages", range, add, signal);
  }
  return data;
}

const plain = (value: unknown): string =>
  value === null || value === undefined
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

function chatText(data: ExportData) {
  const byChat = new Map<number, Row[]>();
  for (const row of data.messages ?? []) {
    const id = Number(row.conversationId);
    const list = byChat.get(id);
    if (list) list.push(row);
    else byChat.set(id, [row]);
  }
  return (data.chats ?? [])
    .map((chat) =>
      [
        `## ${plain(chat.title) || "Chat"}`,
        ...(byChat.get(Number(chat.id)) ?? []).map((row) =>
          row.sender === "user"
            ? plain(row.content)
                .split("\n")
                .map((line) => `> ${line}`)
                .join("\n")
            : plain(row.content),
        ),
      ].join("\n\n"),
    )
    .join("\n\n---\n\n");
}

export function renderExport(data: ExportData, format: "json" | "md") {
  if (format === "json")
    return JSON.stringify(
      { genyxo: "export", version: 1, createdAt: new Date(), ...data },
      null,
      2,
    );
  return [
    ...(data.chats ? [`# chats\n\n${chatText(data)}`] : []),
    ...Object.entries(data)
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
      ),
  ].join("\n\n");
}
