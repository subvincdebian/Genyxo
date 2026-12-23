/** Account /chat/stream only. No I/O, automatic replay, charge calculation or Gateway semantics. */
export type AccountStreamEvent =
  | { type: 'conversation'; conversationId: number; conversationTitle?: string }
  | { type: 'token'; token: string; conversationId: number }
  | { type: 'done'; messageId: number; creditBalance: number }
  | { type: 'server-error'; error: string; conversationId?: number | null; rolledBack?: boolean }
  | { type: 'interrupted'; reason: 'eof' | 'invalid-frame' | 'frame-too-large' }
  | { type: 'unknown' };

// Bound memory even if no blank line ever arrives. Over-budget input requires reconciliation.
export const MAX_FRAME_BYTES = 256 * 1024;

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function invalid(): AccountStreamEvent {
  return { type: 'interrupted', reason: 'invalid-frame' };
}

// Match backend chat-events.serializer.ts and the controller's idempotent replay.
// Deliberately project fields: extension data never becomes an instruction, a token or visible text.
function accountMessage(data: string): AccountStreamEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return invalid();
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
  const { status, token, conversationId, conversationTitle, messageId, creditBalance, error, rolledBack } =
    raw as Record<string, unknown>;
  if (status === 'done') {
    return isId(messageId) && typeof creditBalance === 'number' && Number.isFinite(creditBalance)
      ? { type: 'done', messageId, creditBalance } : invalid();
  }
  if (status === 'conversation') {
    if (!isId(conversationId) || (conversationTitle !== undefined && typeof conversationTitle !== 'string')) return invalid();
    return conversationTitle === undefined ? { type: 'conversation', conversationId }
      : { type: 'conversation', conversationId, conversationTitle };
  }
  if (status !== undefined) return { type: 'unknown' };
  if (error !== undefined) {
    if (typeof error !== 'string' || (rolledBack !== undefined && typeof rolledBack !== 'boolean') ||
        (conversationId !== undefined && conversationId !== null && !isId(conversationId))) return invalid();
    return { type: 'server-error', error,
      ...(conversationId === undefined ? {} : { conversationId }),
      ...(rolledBack === undefined ? {} : { rolledBack }) };
  }
  if (token !== undefined) {
    return typeof token === 'string' && isId(conversationId) ? { type: 'token', token, conversationId } : invalid();
  }
  return { type: 'unknown' };
}

/** One instance per run. Feed contiguous bytes in order. Always call finish() on EOF. */
export class AccountStreamDecoder {
  // A UTF-8 codepoint cannot cross an ASCII line delimiter. Decode complete lines,
  // not transport chunks, so a chunk split inside a multibyte token is harmless.
  #utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  #line = new Uint8Array(256);
  #length = 0;
  #frameBytes = 0;
  #firstLine = true;
  #afterCR = false;
  #data: string[] = [];
  #eventName = '';
  #terminal = false;

  push(chunk: Uint8Array): AccountStreamEvent[] {
    const events: AccountStreamEvent[] = [];
    for (const byte of chunk) {
      if (this.#terminal) break;
      if (this.#afterCR) {
        this.#afterCR = false;
        if (byte === 10) continue;
      }
      if (++this.#frameBytes > MAX_FRAME_BYTES) {
        this.#output({ type: 'interrupted', reason: 'frame-too-large' }, events);
        break;
      }
      if (byte === 10 || byte === 13) {
        this.#afterCR = byte === 13;
        this.#endLine(events);
        this.#length = 0;
      } else {
        if (this.#length === this.#line.length) {
          const next = new Uint8Array(this.#line.length * 2);
          next.set(this.#line);
          this.#line = next;
        }
        this.#line[this.#length++] = byte;
      }
    }
    return events;
  }

  finish(): AccountStreamEvent[] {
    if (this.#terminal) return [];
    const events: AccountStreamEvent[] = [];
    this.#output({ type: 'interrupted', reason: 'eof' }, events);
    return events;
  }

  #endLine(events: AccountStreamEvent[]) {
    let line: string;
    try {
      line = this.#utf8.decode(this.#line.subarray(0, this.#length));
    } catch {
      this.#output(invalid(), events);
      return;
    }
    if (this.#firstLine && line.startsWith('\uFEFF')) line = line.slice(1);
    this.#firstLine = false;
    if (line === '') {
      if (this.#data.length) {
        const event = !this.#eventName || this.#eventName === 'message'
          ? accountMessage(this.#data.join('\n')) : { type: 'unknown' } as const;
        this.#output(event, events);
      }
      this.#eventName = '';
      this.#data = [];
      this.#frameBytes = 0;
      return;
    }
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    if (field !== 'data' && field !== 'event') return;
    const start = colon < 0 ? line.length : colon + (line[colon + 1] === ' ' ? 2 : 1);
    const value = line.slice(start);
    if (field === 'data') this.#data.push(value);
    else this.#eventName = value;
  }

  #output(event: AccountStreamEvent, events: AccountStreamEvent[]) {
    events.push(event);
    if (event.type === 'done' || event.type === 'server-error' || event.type === 'interrupted') {
      this.#terminal = true;
      this.#line = new Uint8Array(0);
      this.#data = [];
      this.#eventName = '';
    }
  }
}
