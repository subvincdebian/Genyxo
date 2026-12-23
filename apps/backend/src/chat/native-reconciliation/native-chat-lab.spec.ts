import { randomBytes } from "node:crypto";
import { request as httpRequest } from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import fastify from "fastify";
import {
  LAB_CHAT_FINAL_TOKEN,
  LAB_CHAT_FIRST_TOKEN,
  LAB_CHAT_MODEL,
  registerChatLabRoutes,
} from "./native-chat-lab";

const issued = () => "gx-lab-native." + randomBytes(32).toString("base64url");
const token = issued(),
  otherSession = issued(),
  otherAccount = issued();
const owner = { accountId: 30, sessionId: "fixture-native-one" };
const peer = { accountId: 31, sessionId: "fixture-native-two" };
const body = (
  clientRequestId: string,
  message = "private synthetic prompt",
) => ({ message, clientRequestId, model: LAB_CHAT_MODEL });
const same = body("req-same-key");
const listen = async (delayMs = 120) => {
  const app = fastify({ logger: false, forceCloseConnections: true });
  const sessions = new Map([
    [token, owner],
    [otherSession, { ...owner, sessionId: "later-session" }],
    [otherAccount, peer],
  ]);
  const verify = jest.fn(
    async (bearer: string) => sessions.get(bearer) ?? null,
  );
  registerChatLabRoutes(app, verify, { doneDelayMs: delayMs });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address() as AddressInfo;
  const url = new URL(`http://127.0.0.1:${address.port}/chat/stream`);
  return { app, url, verify, sessions };
};

function post(
  url: URL,
  dto: unknown,
  bearer: string | undefined,
  headers: Record<string, string> = {},
) {
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1")
    throw new Error("Only fixture loopback is allowed");
  const packet = JSON.stringify(dto);
  return new Promise<IncomingMessage>((resolve, reject) => {
    const req = httpRequest(
      url,
      {
        method: "POST",
        agent: false,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(packet),
          ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
          ...headers,
        },
      },
      resolve,
    );
    req.setTimeout(3000, () =>
      req.destroy(new Error("fixture HTTP timed out")),
    );
    req.on("error", reject);
    req.end(packet);
  });
}

async function drain(response: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of response) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString("utf8");
}

async function firstToken(response: IncomingMessage) {
  const iterator = response.iterator({ destroyOnReturn: false });
  const chunks: Buffer[] = [];
  for (;;) {
    const next = await iterator.next();
    if (next.done) throw new Error("fixture closed before first token");
    chunks.push(Buffer.from(next.value as Buffer));
    const received = Buffer.concat(chunks).toString("utf8");
    if (received.includes(LAB_CHAT_FIRST_TOKEN + '"'))
      return { received, iterator };
  }
}

const frames = (text: string) =>
  text
    .trimEnd()
    .split("\n\n")
    .map((raw) => JSON.parse(raw.slice("data: ".length)));

describe("private desktop chat sidecar fixture", () => {
  it("streams visible text before a separately gated terminal event, and never echoes the prompt", async () => {
    const f = await listen();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    f.verify
      .mockImplementationOnce(async () => owner)
      .mockImplementationOnce(async () => {
        await gate;
        return owner;
      });
    try {
      const response = await post(f.url, same, token);
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toMatch(/^text\/event-stream/);
      const first = await firstToken(response);
      expect(frames(first.received)).toEqual([
        { status: "conversation", conversationId: 1001 },
        { token: LAB_CHAT_FIRST_TOKEN, conversationId: 1001 },
      ]);
      expect(first.received).not.toContain("private synthetic prompt");
      expect(first.received).not.toContain('"done"');
      release();
      const tail: Buffer[] = [];
      for (;;) {
        const next = await first.iterator.next();
        if (next.done) break;
        tail.push(Buffer.from(next.value as Buffer));
      }
      expect(frames(Buffer.concat(tail).toString("utf8"))).toEqual([
        { token: LAB_CHAT_FINAL_TOKEN, conversationId: 1001 },
        { status: "done", messageId: 10_001, creditBalance: 0 },
      ]);
      expect(f.verify).toHaveBeenCalledTimes(2);
    } finally {
      release();
      await f.app.close();
    }
  });

  it("requires a verified opaque native session, validates exact input and never falls back to cookies", async () => {
    const f = await listen();
    try {
      const rejected = [
        [await post(f.url, same, undefined), 401],
        [await post(f.url, same, "web.session.jwt"), 401],
        [await post(f.url, same, issued()), 401],
        [await post(f.url, same, token, { Origin: "https://127.0.0.1" }), 403],
        [await post(f.url, same, token, { Cookie: "gx_session=fixture" }), 403],
        [await post(f.url, same, token, { "Sec-Fetch-Mode": "cors" }), 403],
        [await post(f.url, { ...same, files: [] }, token), 400],
        [
          await post(f.url, { ...same, model: "provider/not-allowed" }, token),
          400,
        ],
        [await post(f.url, body("req-same-key\n"), token), 400],
        [
          await post(f.url, body("req-same-key", "🧪".repeat(1025)), token),
          400,
        ],
      ] as const;
      for (const [response, status] of rejected) {
        expect(response.statusCode).toBe(status);
        expect(await drain(response)).not.toContain(LAB_CHAT_FIRST_TOKEN);
      }
      expect(f.verify).toHaveBeenCalledTimes(5);
      const good = await post(f.url, same, token);
      expect(good.statusCode).toBe(200);
      await drain(good);
    } finally {
      await f.app.close();
    }
  });

  it("client disconnect prevents terminal writes, preserves the scoped no-retry claim, and keeps other accounts separate", async () => {
    const f = await listen(500);
    try {
      const response = await post(f.url, same, token);
      await firstToken(response);
      response.destroy();
      const duplicate = await post(f.url, same, otherSession);
      expect(duplicate.statusCode).toBe(409);
      await drain(duplicate);
      const separate = await post(f.url, same, otherAccount);
      expect(separate.statusCode).toBe(200);
      expect(frames(await drain(separate))).toEqual([
        { status: "conversation", conversationId: 1002 },
        { token: LAB_CHAT_FIRST_TOKEN, conversationId: 1002 },
        { token: LAB_CHAT_FINAL_TOKEN, conversationId: 1002 },
        { status: "done", messageId: 10_002, creditBalance: 0 },
      ]);
      // The disconnected bearer was checked on entry but never after the gate.
      expect(
        f.verify.mock.calls.filter(([value]) => value === token),
      ).toHaveLength(1);
    } finally {
      await f.app.close();
    }
  });

  it("revocation after the first token leaves an incomplete response with no invented done", async () => {
    const f = await listen(200);
    try {
      const response = await post(f.url, same, token);
      const first = await firstToken(response);
      f.sessions.delete(token);
      const terminal = await first.iterator.next();
      expect(terminal.done).toBe(true);
      expect(first.received).not.toContain('"done"');
      expect(f.verify).toHaveBeenCalledTimes(2);
    } finally {
      await f.app.close();
    }
  });
});
