import type { ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";

const LAB_PATH = "/chat/stream";
export const LAB_CHAT_MODEL = "lab-deterministic";
export const LAB_CHAT_FIRST_TOKEN = "Проверка потока Genyxo 🧪";
export const LAB_CHAT_FINAL_TOKEN = ". Локальная фикстура.";
const MAX_PROMPT_BYTES = 4096;
const MAX_BODY_BYTES = 27 * 1024;
const MAX_LAB_REQUESTS = 1024;
const MAX_ACTIVE_STREAMS = 8;
const VERIFY_TIMEOUT_MS = 2000;

type LabPrincipal = { readonly accountId: number; readonly sessionId: string };
type VerifyNativeBearer = (token: string) => Promise<LabPrincipal | null>;

function loopback(address: string | undefined): boolean {
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1"
  );
}

function readRequestId(input: unknown): string | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return undefined;
  const body = input as Record<string, unknown>;
  const { message, model, clientRequestId } = body;
  if (
    Object.keys(body).length !== 3 ||
    model !== LAB_CHAT_MODEL ||
    typeof message !== "string" ||
    !message.trim() ||
    Buffer.byteLength(message, "utf8") > MAX_PROMPT_BYTES ||
    /\p{Surrogate}/u.test(message) ||
    typeof clientRequestId !== "string" ||
    clientRequestId.trim() !== clientRequestId ||
    !/^[A-Za-z0-9_-]{8,64}$/u.test(clientRequestId)
  )
    return undefined;
  return clientRequestId;
}

function frame(value: object): string {
  return `data: ${JSON.stringify(value)}\n\n`;
}

function alive(raw: ServerResponse): boolean {
  return !raw.destroyed && !raw.writableEnded;
}

function stillConnectedAfter(
  raw: ServerResponse,
  delay: number,
): Promise<boolean> {
  if (!alive(raw)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const closed = () => finish(false);
    const timer = setTimeout(() => finish(alive(raw)), delay);
    const finish = (connected: boolean) => {
      clearTimeout(timer);
      raw.removeListener("close", closed);
      resolve(connected);
    };
    raw.once("close", closed);
  });
}

async function verifyBounded(
  verify: VerifyNativeBearer,
  bearer: string,
): Promise<LabPrincipal | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error("lab verifier timeout")),
        VERIFY_TIMEOUT_MS,
      );
    });
    const principal = await Promise.race([deadline, verify(bearer)]);
    return principal &&
      Number.isSafeInteger(principal.accountId) &&
      principal.accountId > 0 &&
      typeof principal.sessionId === "string" &&
      principal.sessionId.length > 0
      ? principal
      : null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Explicit opt-in for the disposable P03 sidecar only. Do not register on AppModule or on a public listener.
 * Fixed tokens are the entire response: no ChatService, external provider, tools, persistence or credit effect.
 * Claim IDs are retained for this lab process so a disconnect does not silently start a second stream.
 */
export function registerChatLabRoutes(
  app: FastifyInstance,
  verifyNativeBearer: VerifyNativeBearer,
  { doneDelayMs = 1500 }: { readonly doneDelayMs?: number } = {},
): void {
  if (
    !Number.isSafeInteger(doneDelayMs) ||
    doneDelayMs < 100 ||
    doneDelayMs > 10_000
  )
    throw new Error("Invalid fixture terminal delay");
  const seen = new Set<string>();
  let active = 0;

  app.post(
    LAB_PATH,
    { bodyLimit: MAX_BODY_BYTES, logLevel: "silent" },
    async (request, reply) => {
      const { socket } = request.raw;
      reply.headers({
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (
        !loopback(socket.localAddress) ||
        !loopback(socket.remoteAddress) ||
        request.headers.origin !== undefined ||
        request.headers.cookie !== undefined ||
        request.headers["sec-fetch-mode"] !== undefined ||
        request.headers["sec-fetch-site"] !== undefined
      )
        return reply.code(403).send({ message: "native_lab_request_required" });
      if (request.url !== LAB_PATH)
        return reply.code(400).send({ message: "invalid_lab_request" });
      const auth = request.headers.authorization ?? "";
      const bearer = /^Bearer (gx-lab-native\.[A-Za-z0-9_-]{43})$/u.exec(
        auth,
      )?.[1];
      if (!bearer || auth !== "Bearer " + bearer)
        return reply
          .code(401)
          .send({ message: "active_native_lab_session_required" });

      let principal: LabPrincipal | null;
      try {
        principal = await verifyBounded(verifyNativeBearer, bearer);
      } catch {
        return reply
          .code(503)
          .send({ message: "native_lab_verifier_unavailable" });
      }
      if (!principal)
        return reply
          .code(401)
          .send({ message: "active_native_lab_session_required" });
      const id = readRequestId(request.body);
      if (!id) return reply.code(400).send({ message: "invalid_lab_request" });
      const scopedId = principal.accountId + ":" + id;
      if (seen.has(scopedId))
        return reply.code(409).send({ message: "lab_request_already_claimed" });
      if (seen.size >= MAX_LAB_REQUESTS || active >= MAX_ACTIVE_STREAMS)
        return reply.code(429).send({ message: "lab_stream_capacity" });

      const raw = reply.raw;
      if (!alive(raw)) return reply;
      seen.add(scopedId);
      const conversationId = 1000 + seen.size;
      const messageId = 10_000 + seen.size;
      active++;
      reply.hijack();
      try {
        raw.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store, no-transform",
          "X-Accel-Buffering": "no",
          "X-Content-Type-Options": "nosniff",
        });
        raw.write(frame({ status: "conversation", conversationId }));
        raw.write(frame({ token: LAB_CHAT_FIRST_TOKEN, conversationId }));
        if (!(await stillConnectedAfter(raw, doneDelayMs))) return reply;
        // Recheck before releasing the remaining text after logout/revocation.
        const current = await verifyBounded(verifyNativeBearer, bearer);
        if (!alive(raw)) return reply;
        if (
          !current ||
          current.accountId !== principal.accountId ||
          current.sessionId !== principal.sessionId
        ) {
          raw.end();
          return reply;
        }
        raw.end(
          frame({ token: LAB_CHAT_FINAL_TOKEN, conversationId }) +
            frame({ status: "done", messageId, creditBalance: 0 }),
        );
      } catch {
        // A missing terminal frame means incomplete. Do not expose internals or retry.
        if (alive(raw)) raw.end();
      } finally {
        active--;
      }
      return reply;
    },
  );
}
