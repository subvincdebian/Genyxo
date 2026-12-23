import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { Test } from "@nestjs/testing";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { NativeDesktopAuthModule } from "../../auth/native-desktop/native-http.module";
import {
  CODE_TTL_MS,
  DESKTOP_CLIENT_ID,
  type CodeStore,
  type Principal,
} from "../../auth/native-desktop/native-login";
import {
  NativeSourcePolicy,
  type TrustedDispatchPlan,
} from "../native-source-policy/source-policy";
import {
  NativeRequestStatusModule,
  type NativeStatusIdentity,
} from "./request-status.module";
import type { OwnedRequestReader } from "./request-status";

const origin = "https://account.example.test";
const key = "loopback-request-01";
const nativePath = "/auth/native";
const statusPath = `/chat/workspace/requests/${key}/status`;
const streamFixturePath = "/test-only/partial-stream";
const fresh = () => randomBytes(32).toString("base64url");
const personal = { kind: "personal", projectId: null } as const;

function nativeFixture() {
  const cookie = fresh();
  const browser: Principal = { accountId: 10, sessionId: "loopback-browser" };
  const native: Principal = {
    accountId: browser.accountId,
    sessionId: "loopback-native",
  };
  const sessions = new Map<string, Principal>();
  const records = new Map<string, { value: string; expiry: number }>();
  const time = { now: 0 };
  const codes: CodeStore = {
    async create(k, v, ttl) {
      if (records.has(k)) return false;
      records.set(k, { value: v, expiry: time.now + ttl });
      return true;
    },
    async readLive(k) {
      const r = records.get(k);
      return r && r.expiry > time.now ? r.value : null;
    },
    async deleteIfLiveAndEqual(k, v) {
      const r = records.get(k);
      return !!r && r.expiry > time.now && r.value === v && records.delete(k);
    },
  };
  const identity = {
    async fromBrowserCookie(s: string) {
      return s === cookie ? browser : null;
    },
    async fromNativeBearer(s: string) {
      return sessions.get(s) ?? null;
    },
  };
  const mod = NativeDesktopAuthModule.register({
    nativeAuth: true,
    consentOrigin: origin,
    codes,
    identity,
    sessions: {
      async issueForActiveBrowserSession(p) {
        if (
          p.accountId !== browser.accountId ||
          p.sessionId !== browser.sessionId
        )
          return null;
        const token = "gx-lab-native." + fresh();
        sessions.set(token, native);
        return { accessToken: token, expiresInSeconds: 90 };
      },
      async revokeCurrentNativeSession(p) {
        for (const [token, session] of sessions) {
          if (
            session.accountId === p.accountId &&
            session.sessionId === p.sessionId
          )
            sessions.delete(token);
        }
      },
    },
  });
  const fromHeader = async (header: string | undefined) =>
    (header?.startsWith("Bearer ") &&
      (await identity.fromNativeBearer(header.slice(7)))) ||
    null;
  const statusIdentity: NativeStatusIdentity = {
    async verifyNativeBearer(token) {
      const principal = await identity.fromNativeBearer(token);
      return principal ? { ...principal, scope: personal } : null;
    },
  };
  return {
    mod,
    cookie,
    browser,
    native,
    sessions,
    fromHeader,
    time,
    statusIdentity,
  };
}

function statusFixture(identity: NativeStatusIdentity) {
  const state = {
    claimed: false,
    complete: false,
    reads: 0,
    charges: 0,
    generations: 0,
  };
  const records: OwnedRequestReader = {
    async find(user, requestId) {
      state.reads++;
      if (!state.claimed || user !== 10 || requestId !== key) return null;
      return {
        ownerId: 10,
        requestKey: key,
        scope: personal,
        phase: state.complete ? "complete" : "processing",
        conversationId: 129,
        messageId: state.complete ? 258 : null,
      };
    },
    async canReadConversation(user, id) {
      return user === 10 && id === 129;
    },
    async canReadMessage(user, conversationId, id) {
      return user === 10 && conversationId === 129 && id === 258;
    },
  };
  return {
    state,
    mod: NativeRequestStatusModule.register({
      requestStatus: true,
      records,
      identity,
    }),
  };
}

function loopbackUrl(url: string) {
  const address = new URL(url);
  if (
    address.protocol !== "http:" ||
    address.hostname !== "127.0.0.1" ||
    address.username ||
    address.password
  ) {
    throw new Error("loopback-only fixture");
  }
  return address;
}

function loopbackFetch(url: string, init: RequestInit = {}) {
  return fetch(loopbackUrl(url), {
    ...init,
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(4000),
  });
}

// Unlike Node fetch, this has no browser Sec-Fetch-Mode header. The P03 route
// intentionally rejects browser-shaped exchange and revoke requests.
function nativeHttp(
  url: string,
  method: "GET" | "POST",
  body?: object,
  headers: Record<string, string> = {},
) {
  const payload = body ? JSON.stringify(body) : undefined;
  return new Promise<Response>((resolve, reject) => {
    const req = httpRequest(
      loopbackUrl(url),
      {
        method,
        agent: false,
        headers: {
          ...(payload
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve(
            new Response(text || null, { status: res.statusCode ?? 500 }),
          ),
        );
      },
    );
    req.setTimeout(3000, () =>
      req.destroy(new Error("native fixture timed out")),
    );
    req.on("error", reject);
    req.end(payload);
  });
}

const nativePost = (
  url: string,
  body: object,
  headers?: Record<string, string>,
) => nativeHttp(url, "POST", body, headers);

describe("Account desktop contracts together, isolated loopback", () => {
  it("authenticates one native session, reconciles a disconnected request without retry, and refuses source fallback", async () => {
    const auth = nativeFixture();
    const status = statusFixture(auth.statusIdentity);
    const context = await Test.createTestingModule({
      imports: [auth.mod, status.mod],
    }).compile();
    const fastify = new FastifyAdapter();
    const app = context.createNestApplication<NestFastifyApplication>(fastify, {
      logger: false,
    });
    const callback = createServer((req, res) => {
      void (async () => {
        if (
          req.method !== "POST" ||
          req.url !== "/oauth/native/callback" ||
          req.headers.origin !== origin ||
          !req.headers["content-type"]?.startsWith(
            "application/x-www-form-urlencoded",
          )
        ) {
          res.writeHead(400).end();
          return;
        }
        let raw = "";
        for await (const chunk of req) {
          raw += Buffer.from(chunk as Uint8Array).toString("ascii");
          if (raw.length > 1024) {
            res.writeHead(413).end();
            return;
          }
        }
        const fields = new URLSearchParams(raw);
        if ([...fields.keys()].sort().join(",") !== "code,state") {
          res.writeHead(400).end();
          return;
        }
        captured = {
          code: fields.get("code") ?? "",
          state: fields.get("state") ?? "",
        };
        res.writeHead(204, { "Cache-Control": "no-store" }).end();
      })().catch(() => res.writeHead(500).end());
    });
    let captured: { code: string; state: string } | undefined;
    // This test-only handler does NOT import ChatService or a provider. It models
    // one accepted POST with a charge/claim and a connection dropped mid-event.
    let severFixtureStream: (() => void) | undefined;
    fastify.getInstance().post(streamFixturePath, async (req, reply) => {
      const peer = await auth.fromHeader(req.headers.authorization);
      if (peer?.accountId !== 10) return reply.code(401).send();
      if (status.state.claimed) return reply.code(409).send();
      status.state.claimed = true;
      status.state.generations++;
      status.state.charges++;
      reply.hijack();
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
      });
      reply.raw.write('data: {"phase":"processing"');
      severFixtureStream = () => reply.raw.destroy();
      return reply;
    });

    try {
      callback.listen(0, "127.0.0.1");
      await once(callback, "listening");
      const loopback = `http://127.0.0.1:${(callback.address() as AddressInfo).port}/oauth/native/callback`;
      await app.listen(0, "127.0.0.1");
      const account = await app.getUrl();
      const req = (url: string, init?: RequestInit) =>
        loopbackFetch(account + url, init);
      const jsonPost = (
        url: string,
        body: object,
        headers: Record<string, string> = {},
      ) =>
        req(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        });

      expect((await req(statusPath)).status).toBe(401);
      const verifier = fresh(),
        state = fresh();
      const approve = async () => {
        const res = await jsonPost(
          nativePath + "/authorize",
          {
            client_id: DESKTOP_CLIENT_ID,
            redirect_uri: loopback,
            state,
            code_challenge: createHash("sha256")
              .update(verifier)
              .digest("base64url"),
            code_challenge_method: "S256",
            decision: "approve",
          },
          { Cookie: "gx_session=" + auth.cookie, Origin: origin },
        );
        expect(res.status).toBe(200);
        expect(res.headers.has("location")).toBe(false);
        const html = await res.text();
        const action = /<form method="post" action="([^"]+)">/.exec(html)?.[1];
        const code = /name="code" value="([A-Za-z0-9_-]{43})"/.exec(html)?.[1];
        const returnedState = /name="state" value="([A-Za-z0-9_-]{43})"/.exec(
          html,
        )?.[1];
        if (action !== loopback || !code || !returnedState)
          throw new Error("unexpected callback form");
        expect(
          (
            await loopbackFetch(action, {
              method: "POST",
              headers: { Origin: origin },
              body: new URLSearchParams({ code, state: returnedState }),
            })
          ).status,
        ).toBe(204);
        if (!captured || captured.state !== state || captured.code !== code)
          throw new Error("callback did not deliver matching state");
        return {
          grant_type: "authorization_code",
          client_id: DESKTOP_CLIENT_ID,
          redirect_uri: loopback,
          state: captured.state,
          code: captured.code,
          code_verifier: verifier,
        };
      };

      const expired = await approve();
      auth.time.now += CODE_TTL_MS;
      expect(
        (await nativePost(account + nativePath + "/exchange", expired)).status,
      ).toBe(400);
      expect(auth.sessions.size).toBe(0);
      const valid = await approve();
      const exchange = await nativePost(
        account + nativePath + "/exchange",
        valid,
      );
      expect(exchange.status).toBe(200);
      const token = ((await exchange.json()) as { access_token: string })
        .access_token;
      const headers = { Authorization: "Bearer " + token };
      expect(
        (await nativePost(account + nativePath + "/exchange", valid)).status,
      ).toBe(400);

      const statusGet = () =>
        nativeHttp(account + statusPath, "GET", undefined, headers);
      expect((await statusGet()).status).toBe(404);
      const stream = await jsonPost(
        streamFixturePath,
        { clientRequestId: key },
        headers,
      );
      expect(stream.status).toBe(200);
      const reading = stream.body?.getReader();
      if (!reading || !severFixtureStream)
        throw new Error("fixture stream did not start");
      const first = await reading.read();
      expect(new TextDecoder().decode(first.value)).toBe(
        'data: {"phase":"processing"',
      );
      severFixtureStream();
      await expect(reading.read()).rejects.toThrow();
      const unknown = await statusGet();
      expect(unknown.status).toBe(200);
      expect(await unknown.json()).toEqual({
        clientRequestId: key,
        phase: "processing",
        conversationId: 129,
        messageId: null,
        credits: { state: "unknown" },
      });
      status.state.complete = true;
      const final = await statusGet();
      expect(await final.json()).toEqual({
        clientRequestId: key,
        phase: "complete",
        conversationId: 129,
        messageId: 258,
        credits: { state: "unknown" },
      });
      expect(status.state).toMatchObject({
        generations: 1,
        charges: 1,
        reads: 3,
      });

      const principal = await auth.fromHeader(headers.Authorization);
      if (!principal) throw new Error("native session was not registered");
      const permission = { ...principal, tenantId: "loopback-tenant" };
      const sourceKey = "loopback-source-01";
      const fallback: TrustedDispatchPlan = {
        ...permission,
        projectId: "loopback-project",
        requestId: sourceKey,
        attachments: [
          {
            sourceId: "fixture-id",
            sourceVersion: "v1",
            fragmentSetId: "fixture-manifest",
          },
        ],
        recipientId: "not-approved",
        modelId: "synthetic/model",
        dispatchProfileId: "alternate-profile",
        dispatchProfileVersion: "v1",
        channel: "desktop",
        mode: "restricted-ephemeral-v1",
        attempt: "fallback",
        delivery: "direct",
        capabilities: {
          fallback: false,
          retry: false,
          redirect: false,
          tools: false,
          plugins: false,
          webSearch: false,
          memory: false,
          codeExecution: false,
          scheduledWork: false,
          sharedHistory: false,
          persistSharedConversation: false,
        },
      };
      // Test fake egress counters; neither plaintext data nor a provider is present.
      const readSource = jest.fn(),
        send = jest.fn();
      const consumeIfCurrent = jest.fn();
      const policy = new NativeSourcePolicy(
        {
          resolveDispatch: async () => fallback,
          consumeIfCurrent,
        },
        { enabled: true },
      );
      const decision = await policy.authorize(permission, sourceKey, fresh());
      if (decision.state === "authorized") {
        readSource();
        send();
      }
      expect(decision).toEqual({ state: "denied" });
      expect(consumeIfCurrent).not.toHaveBeenCalled();
      expect(readSource).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      expect(status.state).toMatchObject({ generations: 1, charges: 1 });

      expect(
        (await nativePost(account + nativePath + "/revoke", {}, headers))
          .status,
      ).toBe(204);
      expect((await statusGet()).status).toBe(401);
      expect(status.state).toMatchObject({
        reads: 3,
        generations: 1,
        charges: 1,
      });
    } finally {
      severFixtureStream?.();
      callback.closeAllConnections();
      await new Promise<void>((resolve) => callback.close(() => resolve()));
      await app.close();
    }
  }, 15000);
});
