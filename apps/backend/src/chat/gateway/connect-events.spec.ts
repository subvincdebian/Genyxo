import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { ConfigService } from "@nestjs/config";
import { AiGatewayClient, type GatewayStreamEvent } from "./ai-gateway.client";
import { readGatewayEvents } from "./connect-events";

const frame = (flags: number, body: string) => {
  const b = Buffer.from(body);
  const h = Buffer.alloc(5);
  h[0] = flags;
  h.writeUInt32BE(b.length, 1);
  return Buffer.concat([h, b]);
};
const event = (seq: number, type: string) =>
  frame(
    0,
    JSON.stringify({
      stream_id: "test-stream",
      event_id: seq + "-0",
      seq,
      type,
      ...(type === "delta" ? { delta: "Привет" } : {}),
    }),
  );
const end = frame(2, "{}");
async function collect(parts: Uint8Array[]) {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const b of parts) c.enqueue(b);
      c.close();
    },
  });
  const out: GatewayStreamEvent[] = [];
  for await (const e of readGatewayEvents(body.getReader())) out.push(e);
  return out;
}

it("joins split UTF-8 Connect envelopes, including the mandatory terminal and trailer", async () => {
  const bytes = Buffer.concat([
    event(1, "started"),
    event(2, "delta"),
    event(3, "done"),
    end,
  ]);
  expect(
    (await collect(Array.from(bytes, (b) => Uint8Array.of(b)))).map(
      (e) => e.type,
    ),
  ).toEqual(["started", "delta", "done"]);
  expect((await collect([bytes]))[1].delta).toBe("Привет");
});
it.each([
  ["EOF after a delta", [event(1, "delta")]],
  ["EOF even after done without trailer", [event(1, "done")]],
  ["partial frame", [end.subarray(0, 4)]],
  ["incomplete application stream", [event(1, "started"), end]],
  [
    "Connect terminal error",
    [event(1, "done"), frame(2, '{"error":{"message":"private text"}}')],
  ],
  ["invalid JSON", [frame(0, "private data")]],
  ["unsupported compression", [frame(1, "{}")]],
  ["skipped event", [event(1, "started"), event(3, "done"), end]],
  ["events after terminal", [event(1, "done"), event(2, "delta"), end]],
  ["oversized envelope", [Buffer.from([0, 1, 0, 0, 0])]],
] as const)("rejects %s without echoing payload", async (_name, frames) => {
  await expect(collect([...frames])).rejects.toThrow(
    /^ai-gateway stream (protocol error|incomplete|failed)$/,
  );
});
it("calls the real HTTP client and rejects a web fallback instead of completing a chat", async () => {
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    req.resume();
    res
      .writeHead(200, { "Content-Type": "text/html" })
      .end("not a model response");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const client = new AiGatewayClient(
      new ConfigService({ AI_GATEWAY_URL: "http://127.0.0.1:" + port }),
    );
    const it = client.streamChat({
      model: "example",
      messages: [],
      cancel_on_disconnect: true,
    });
    await expect(it.next()).rejects.toThrow("protocol error");
    expect(requests).toBe(1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
