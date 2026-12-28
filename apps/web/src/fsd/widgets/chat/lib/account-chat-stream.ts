export type StreamResult =
  | { type: "interrupted" }
  | { type: "done"; messageId: number; creditBalance: number }
  | { type: "server-error"; message: string; rolledBack?: true };
export type StreamUpdate = {
  conversationId?: string;
  token?: string;
  thinking?: string;
  route?: unknown;
  plan?: unknown;
  step?: { title: string; at?: number };
  sources?: unknown;
  reasoning?: unknown;
  next?: unknown;
};
const MAX_FRAME = 256 * 1024;

const positiveId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const conversationId = (value: unknown): string | undefined =>
  positiveId(value)
    ? String(value)
    : typeof value === "string" &&
        /^[1-9]\d{0,15}$/u.test(value) &&
        positiveId(Number(value))
      ? value
      : undefined;
const nonempty = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

function packet(data: string): StreamResult | StreamUpdate | null {
  const trimmed = data.trim();
  if (!trimmed || trimmed === "[DONE]") return null;
  let wire: unknown;
  try {
    wire = JSON.parse(data);
  } catch {
    // Historical plain text SSE is supported; broken JSON is not painted as a reply.
    return ["{", "[", '"'].includes(trimmed.charAt(0))
      ? { type: "interrupted" }
      : { token: data };
  }
  if (typeof wire === "string") return { token: wire };
  if (!wire || typeof wire !== "object" || Array.isArray(wire))
    return { type: "interrupted" };
  const raw = wire as Record<string, unknown>;
  if (raw.error !== undefined) {
    const message = nonempty(raw.error)?.trim();
    return message
      ? {
          type: "server-error",
          message,
          ...(raw.rolledBack === true ? { rolledBack: true as const } : {}),
        }
      : { type: "interrupted" };
  }
  if (raw.status === "done") {
    return positiveId(raw.messageId) &&
      typeof raw.creditBalance === "number" &&
      Number.isFinite(raw.creditBalance)
      ? {
          type: "done",
          messageId: raw.messageId,
          creditBalance: raw.creditBalance,
        }
      : { type: "interrupted" };
  }
  if (raw.status === "thought")
    return typeof raw.text === "string" ? { thinking: raw.text } : null;
  if (raw.status === "route" && raw.route) return { route: raw.route };
  if (raw.status === "plan" && raw.plan) return { plan: raw.plan };
  if (raw.status === "reasoning" && raw.reasoning)
    return { reasoning: raw.reasoning };
  if (raw.status === "next") return { next: raw.suggestions };
  if (raw.status === "activity" && nonempty(raw.step))
    return {
      step: {
        title: String(raw.step),
        ...(typeof raw.at === "number" && Number.isFinite(raw.at)
          ? { at: raw.at }
          : {}),
      },
      ...(Array.isArray(raw.sources) ? { sources: raw.sources } : {}),
    };
  if (raw.status !== undefined && raw.status !== "conversation") return null;
  const id = raw.conversationId ?? raw.chatId;
  const key = conversationId(id);
  if ((id !== undefined || raw.status === "conversation") && !key)
    return { type: "interrupted" };
  if (raw.token !== undefined && typeof raw.token !== "string")
    return { type: "interrupted" };
  return {
    conversationId: key,
    token: nonempty(raw.token) ?? nonempty(raw.delta) ?? nonempty(raw.content),
    thinking: nonempty(raw.thinking),
  };
}

/** Account SSE only. No resubmit, billing decisions, or synthesized completion. */
export async function consumeAccountChatStream(
  response: Response,
  update: (update: StreamUpdate) => boolean,
): Promise<StreamResult> {
  if (!response.body) return { type: "interrupted" };
  if (
    response.headers
      .get("content-type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase() !== "text/event-stream"
  ) {
    void response.body.cancel().catch(() => undefined);
    return { type: "interrupted" };
  }
  const reader = response.body.getReader();
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let line = new Uint8Array(256);
  let size = 0;
  let frameSize = 0;
  let afterCR = false;
  let firstLine = true;
  let data: string[] = [];
  let eventName = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return { type: "interrupted" };
      for (const byte of value) {
        if (afterCR) {
          afterCR = false;
          if (byte === 10) continue;
        }
        if (++frameSize > MAX_FRAME) return { type: "interrupted" };
        if (byte !== 10 && byte !== 13) {
          if (size === line.length) {
            const bigger = new Uint8Array(line.length * 2);
            bigger.set(line);
            line = bigger;
          }
          line[size++] = byte;
          continue;
        }
        afterCR = byte === 13;
        const decoded = utf8.decode(line.subarray(0, size));
        const text = firstLine ? decoded.replace(/^\uFEFF/u, "") : decoded;
        firstLine = false;
        size = 0;
        if (!text) {
          const result =
            data.length && (!eventName || eventName === "message")
              ? packet(data.join("\n"))
              : null;
          data = [];
          frameSize = 0;
          eventName = "";
          if (result) {
            if ("type" in result) return result;
            if (!update(result)) return { type: "interrupted" };
          }
          continue;
        }
        const separator = text.indexOf(":");
        const field = separator >= 0 ? text.slice(0, separator) : text;
        const valueStart =
          separator < 0
            ? text.length
            : separator + (text[separator + 1] === " " ? 2 : 1);
        if (field === "data") data.push(text.slice(valueStart));
        if (field === "event") eventName = text.slice(valueStart);
      }
    }
  } catch {
    return { type: "interrupted" };
  } finally {
    // A terminal frame must not leave the body locked, even if the peer never closes.
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Move only this request's optimistic messages; do not migrate old turns or drafts. */
export function moveOptimisticTurn<T extends { id: string }>(
  messages: Record<string, T[]>,
  from: string,
  to: string,
  userId: string,
  assistantId: string,
): Record<string, T[]> | null {
  const owns = (item: T) => item.id === userId || item.id === assistantId;
  const source = messages[from] ?? [];
  const turn = source.filter(owns);
  if (
    from === to ||
    turn.length !== 2 ||
    !turn.some((item) => item.id === userId) ||
    !turn.some((item) => item.id === assistantId)
  )
    return null;
  return {
    ...messages,
    [from]: source.filter((item) => !owns(item)),
    [to]: [...(messages[to] ?? []).filter((item) => !owns(item)), ...turn],
  };
}
