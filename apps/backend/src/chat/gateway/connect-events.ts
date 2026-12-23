import type { GatewayStreamEvent } from "./ai-gateway.client";

const MAX_PAYLOAD = 4 << 20;
const KINDS = new Set(["started", "delta", "usage", "done", "error"]);
const invalid = () => new Error("ai-gateway stream protocol error");

/** Read Connect envelopes incrementally: neither a clean TCP EOF nor an HTTP
 * 200 implies the provider finished. Never surface untrusted frame contents. */
export async function* readGatewayEvents(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<GatewayStreamEvent> {
  const header = Buffer.alloc(5);
  let headerUsed = 0;
  let body: Buffer | undefined;
  let used = 0;
  let flags = 0;
  let terminal = false;
  let id: string | undefined;
  let lastSeq: number | undefined;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) throw new Error("ai-gateway stream incomplete");
      const chunk = next.value;
      let offset = 0;
      while (offset < chunk.byteLength) {
        if (!body) {
          const n = Math.min(5 - headerUsed, chunk.byteLength - offset);
          header.set(chunk.subarray(offset, offset + n), headerUsed);
          headerUsed += n;
          offset += n;
          if (headerUsed < 5) continue;
          const size = header.readUInt32BE(1);
          flags = header[0];
          if ((flags !== 0 && flags !== 2) || size < 2 || size > MAX_PAYLOAD)
            throw invalid();
          body = Buffer.allocUnsafe(size);
        }
        const n = Math.min(body.byteLength - used, chunk.byteLength - offset);
        body.set(chunk.subarray(offset, offset + n), used);
        used += n;
        offset += n;
        if (used < body.byteLength) continue;
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(body),
          );
        } catch {
          throw invalid();
        }
        headerUsed = 0;
        body = undefined;
        used = 0;
        if (!data || typeof data !== "object" || Array.isArray(data))
          throw invalid();
        if (flags === 2) {
          if (Object.hasOwn(data, "error"))
            throw new Error("ai-gateway stream failed");
          if (!terminal || offset !== chunk.byteLength) throw invalid();
          return;
        }
        const { type, seq, stream_id, event_id } = data;
        if (
          terminal ||
          typeof type !== "string" ||
          !KINDS.has(type) ||
          typeof seq !== "number" ||
          !Number.isSafeInteger(seq) ||
          seq < 1 ||
          (lastSeq !== undefined && seq !== lastSeq + 1) ||
          typeof event_id !== "string" ||
          !event_id ||
          typeof stream_id !== "string" ||
          !stream_id ||
          (id !== undefined && stream_id !== id) ||
          (type === "delta" && typeof data.delta !== "string")
        )
          throw invalid();
        id = stream_id;
        lastSeq = seq;
        terminal = type === "done" || type === "error";
        yield data as unknown as GatewayStreamEvent;
      }
    }
  } finally {
    // On early return, release the HTTP subscriber, not just its JS lock.
    // Go decides whether that subscriber owns or merely watches the producer.
    try {
      await reader.cancel();
    } catch {
      /* already aborted */
    }
    reader.releaseLock();
  }
}
