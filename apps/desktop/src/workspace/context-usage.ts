import type { Chat } from "./chat-state.ts";
import { count, isRow, type Row } from "./values.ts";

export type ContextUsage = Readonly<{
  used: number;
  limit: number;
  parts: Readonly<{
    messages: number;
    files: number;
    project: number;
    summary: number;
  }>;
  sent: number | null;
  compacted: boolean;
}>;

export const DEFAULT_LIMIT = 100_000;

export function readContext(value: unknown): ContextUsage | null {
  if (!isRow(value) || count(value.limit) <= 0) return null;
  const parts: Row = isRow(value.parts) ? value.parts : {};
  return {
    used: count(value.used),
    limit: count(value.limit),
    parts: {
      messages: count(parts.messages),
      files: count(parts.files),
      project: count(parts.project),
      summary: count(parts.summary),
    },
    sent: count(value.sent) || null,
    compacted: value.compacted === true,
  };
}

export function contextOf(
  chat: Chat,
  limit: number | null,
): Readonly<{ usage: ContextUsage; exact: boolean }> {
  if (chat.context)
    return {
      usage: limit ? { ...chat.context, limit } : chat.context,
      exact: true,
    };
  const messages = chat.messages.reduce(
    (sum, message) => sum + Math.ceil(message.text.length / 3) + 32,
    0,
  );
  return {
    usage: {
      used: messages,
      limit: limit ?? DEFAULT_LIMIT,
      parts: { messages, files: 0, project: 0, summary: 0 },
      sent: null,
      compacted: false,
    },
    exact: false,
  };
}

export const contextShare = ({ used, limit }: ContextUsage) =>
  Math.min(1, used / limit);
