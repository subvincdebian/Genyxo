import { randomBytes, createHash } from "node:crypto";
import { Test } from "@nestjs/testing";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { DynamicModule, INestApplication } from "@nestjs/common";
import request from "supertest";
import { NativeDesktopAuthModule } from "./native-http.module";
import { DESKTOP_CLIENT_ID } from "./native-login";
import type { CodeStore, Principal } from "./native-login";

const origin = "https://account.example.test";
const callback = "http://127.0.0.1:50501/oauth/native/callback";
const principal: Principal = {
  accountId: 1,
  sessionId: "synthetic-browser-session",
};
const fresh = () => randomBytes(32).toString("base64url");

async function start(mod: DynamicModule) {
  const t = await Test.createTestingModule({ imports: [mod] }).compile();
  const app = t.createNestApplication(new FastifyAdapter(), { logger: false });
  await app.listen(0, "127.0.0.1");
  return app;
}

function wiring() {
  const cookie = fresh(),
    bearer = fresh();
  const records = new Map<string, string>();
  // HTTP routing fake; time/atomic interleavings are tested in the grant suite.
  const codes: CodeStore = {
    async create(k, v) {
      if (records.has(k)) return false;
      records.set(k, v);
      return true;
    },
    async readLive(k) {
      return records.get(k) ?? null;
    },
    async deleteIfLiveAndEqual(k, v) {
      return records.get(k) === v && records.delete(k);
    },
  };
  const issued = new Set<string>();
  const native = {
    accountId: principal.accountId,
    sessionId: "test-native-session",
  };
  return {
    cookie,
    bearer,
    records,
    issued,
    mod: NativeDesktopAuthModule.register({
      nativeAuth: true,
      consentOrigin: origin,
      codes,
      identity: {
        async fromBrowserCookie(s) {
          return s === cookie ? principal : null;
        },
        async fromNativeBearer(s) {
          return s === bearer && issued.has(s) ? native : null;
        },
      },
      sessions: {
        async issueForActiveBrowserSession(p) {
          if (
            p.sessionId !== principal.sessionId ||
            p.accountId !== principal.accountId
          )
            return null;
          issued.add(bearer);
          return { accessToken: bearer, expiresInSeconds: 90 };
        },
        async revokeCurrentNativeSession(p) {
          if (p.sessionId === native.sessionId) issued.delete(bearer);
        },
      },
    }),
  };
}

describe("isolated Nest native login routes", () => {
  const route = (verb: string) => "/auth/native/" + verb;
  let app: INestApplication;
  afterEach(async () => {
    if (app) await app.close();
  });

  it("does not register endpoints by default", async () => {
    app = await start(NativeDesktopAuthModule.register());
    for (const verb of ["authorize", "exchange", "cancel", "revoke"]) {
      await request(app.getHttpServer()).post(route(verb)).send({}).expect(404);
    }
  });

  it("requires same-origin cookie consent; returns only a POST form; exchanges and revokes a separate native credential", async () => {
    const w = wiring();
    app = await start(w.mod);
    const api = request(app.getHttpServer());
    const verifier = fresh();
    const approval = {
      client_id: DESKTOP_CLIENT_ID,
      redirect_uri: callback,
      state: fresh(),
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      decision: "approve",
    };
    const authorize = () =>
      api.post(route("authorize")).set("Cookie", "gx_session=" + w.cookie);
    await authorize().send(approval).expect(403);
    await authorize()
      .set("Origin", origin)
      .set("Sec-Fetch-Site", "cross-site")
      .send(approval)
      .expect(403);
    await api
      .post(route("authorize"))
      .set("Origin", origin)
      .send(approval)
      .expect(401);
    await authorize()
      .set("Origin", origin)
      .send({ ...approval, accountId: 7 })
      .expect(400);
    await authorize()
      .set("Origin", origin)
      .send({ ...approval, decision: "deny" })
      .expect(400);
    expect(w.records.size).toBe(0);
    const approved = await authorize()
      .set("Origin", origin)
      .type("form")
      .send(approval)
      .expect(200);
    expect(approved.headers["cache-control"]).toBe("no-store");
    expect(approved.headers["referrer-policy"]).toBe("no-referrer");
    expect(approved.headers["location"]).toBeUndefined();
    expect(approved.text).toContain(
      `<form method="post" action="${callback}">`,
    );
    expect(approved.text).not.toContain(w.bearer);
    expect(approved.text).not.toContain(w.cookie);
    expect(approved.text).not.toContain(verifier);
    expect(approved.text).toContain(approval.state);
    const code = /name="code" value="([A-Za-z0-9_-]{43})"/.exec(
      approved.text,
    )?.[1];
    expect(code).toBeDefined();
    const exchange = {
      grant_type: "authorization_code",
      client_id: DESKTOP_CLIENT_ID,
      redirect_uri: callback,
      state: approval.state,
      code,
      code_verifier: verifier,
    };
    await api
      .post(route("exchange"))
      .set("Origin", origin)
      .send(exchange)
      .expect(403);
    await api
      .post(route("exchange"))
      .set("Cookie", "gx_session=" + w.cookie)
      .send(exchange)
      .expect(403);
    await api
      .post(route("exchange") + "?notAllowed=true")
      .send(exchange)
      .expect(400);
    const result = await api.post(route("exchange")).send(exchange).expect(200);
    expect(result.body).toEqual({
      token_type: "Bearer",
      access_token: w.bearer,
      expires_in: 90,
    });
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.headers["set-cookie"]).toBeUndefined();
    await api.post(route("exchange")).send(exchange).expect(400);
    await api.post(route("revoke")).send({}).expect(401);
    await api
      .post(route("revoke"))
      .set("Authorization", "Bearer " + w.cookie)
      .send({})
      .expect(401);
    expect(w.issued.size).toBe(1);
    await api
      .post(route("revoke"))
      .set("Authorization", "Bearer " + w.bearer)
      .send({ accountId: 7 })
      .expect(400);
    await api
      .post(route("revoke"))
      .set("Authorization", "Bearer " + w.bearer)
      .send({})
      .expect(204);
    expect(w.issued.size).toBe(0);
    await api
      .post(route("revoke"))
      .set("Authorization", "Bearer " + w.bearer)
      .send({})
      .expect(401);
  });

  it("withdraws pending approval by cookie only; does not echo the handle", async () => {
    const w = wiring();
    app = await start(w.mod);
    const api = request(app.getHttpServer());
    const headers = { Cookie: "gx_session=" + w.cookie, Origin: origin };
    const a = await api
      .post(route("authorize"))
      .set(headers)
      .send({
        client_id: DESKTOP_CLIENT_ID,
        redirect_uri: callback,
        state: fresh(),
        code_challenge: fresh(),
        code_challenge_method: "S256",
        decision: "approve",
      })
      .expect(200);
    const code = /name="code" value="([A-Za-z0-9_-]{43})"/.exec(a.text)?.[1];
    await api.post(route("cancel")).send({ code }).expect(403);
    expect(w.records.size).toBe(1);
    const canceled = await api
      .post(route("cancel"))
      .set(headers)
      .send({ code })
      .expect(204);
    expect(canceled.text).toBe("");
    expect(w.records.size).toBe(0);
  });
});
