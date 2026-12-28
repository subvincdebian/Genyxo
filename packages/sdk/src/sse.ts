import { APIConnectionError } from './errors.js';
import type { StreamEvent } from './types.js';

type ReadResult = Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>['read']>>;

async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal | undefined,
  idleTimeoutMs: number,
): Promise<ReadResult | 'aborted'> {
  if (signal?.aborted) return 'aborted';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const interrupted = new Promise<'aborted'>((resolve, reject) => {
    onAbort = () => resolve('aborted');
    signal?.addEventListener('abort', onAbort, { once: true });
    if (idleTimeoutMs > 0) {
      timer = setTimeout(
        () => reject(new APIConnectionError(`No data from the Genyxo API for ${Math.ceil(idleTimeoutMs / 1000)} s`)),
        idleTimeoutMs,
      );
    }
  });
  try {
    return await Promise.race([reader.read(), interrupted]);
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Zero-dependency RFC 8895 Server-Sent Events parser over a Web ReadableStream.
 * Preserves event `id` (for Last-Event-ID resumption) and `event` type.
 */
export async function* parseSSEStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  idleTimeoutMs = 0,
): AsyncGenerator<StreamEvent, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let eventId: string | undefined;
  let eventName: string | undefined;
  let dataLines: string[] = [];
  let finished = false;

  const flush = (): StreamEvent | null => {
    if (dataLines.length === 0) {
      eventId = undefined;
      eventName = undefined;
      return null;
    }
    const evt: StreamEvent = { data: dataLines.join('\n') };
    if (eventId !== undefined) evt.id = eventId;
    if (eventName !== undefined) evt.event = eventName;
    eventId = undefined;
    eventName = undefined;
    dataLines = [];
    return evt;
  };

  try {
    while (true) {
      const next = await readChunk(reader, signal, idleTimeoutMs);
      if (next === 'aborted') return;
      const { value, done } = next;
      if (done) {
        finished = true;
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf('\n');

      while (newlineIdx !== -1) {
        let line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        if (line.endsWith('\r')) {
          line = line.slice(0, -1);
        }

        if (line === '') {
          const evt = flush();
          if (evt) yield evt;
        } else if (!line.startsWith(':')) {
          const colonIdx = line.indexOf(':');
          const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
          let val = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
          if (val.startsWith(' ')) val = val.slice(1);

          if (field === 'data') {
            dataLines.push(val);
          } else if (field === 'event') {
            eventName = val;
          } else if (field === 'id' && !val.includes('\0')) {
            eventId = val;
          }
        }

        newlineIdx = buffer.indexOf('\n');
      }
    }

    buffer += decoder.decode();
    if (buffer.length > 0) {
      for (const rawLine of buffer.split(/\r?\n/)) {
        if (rawLine.startsWith('data:')) {
          const v = rawLine.slice(5);
          dataLines.push(v.startsWith(' ') ? v.slice(1) : v);
        }
      }
    }
    const tail = flush();
    if (tail) yield tail;
  } finally {
    if (!finished) await reader.cancel(signal?.reason).catch(() => undefined);
    reader.releaseLock();
  }
}
