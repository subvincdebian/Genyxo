import { createHash, randomBytes } from "node:crypto";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { createNativeLabApp } from "./native-lab-app";
import { LAB_ORIGIN } from "./native-lab-browser";
import {
  CODE_TTL_MS,
  DESKTOP_CLIENT_ID,
  type CodeStore,
  type Principal,
} from "./native-login";

const authority = "127.0.0.1:38443";
const callback = "http://127.0.0.1:49321/oauth/native/callback";
const root = "/auth/native";
const random = () => randomBytes(32).toString("base64url");
const principal = { accountId: 41, sessionId: "isolated-web-fixture" };
const native = { accountId: 41, sessionId: "lab-native:synthetic" };

async function fixture() {
  const time = { value: 0 };
  const state = new Map<string, { v: string; until: number }>();
  const issued = new Map<string, Principal>();
  const codes: CodeStore = {
    async create(k, v, ttl) {
      if (state.has(k)) return false;
      state.set(k, { v, until: time.value + ttl });
      return true;
    },
    async readLive(k) {
      const r = state.get(k);
      return r && r.until > time.value ? r.v : null;
    },
    async deleteIfLiveAndEqual(k, v) {
      const r = state.get(k);
      return !!r && r.until > time.value && r.v === v && state.delete(k);
    },
  };
  const loginSyntheticAccount = jest.fn(async () => principal);
  const isActiveBrowserSession = jest.fn(async () => true);
  const app = await createNativeLabApp(
    new FastifyAdapter({ logger: false, bodyLimit: 4096 }),
    {
      codes,
      now: () => time.value,
      loginSyntheticAccount,
      isActiveBrowserSession,
      identity: {
        async fromBrowserCookie() {
          return principal;
        },
        async fromNativeBearer(s) {
          return issued.get(s) ?? null;
        },
      },
      sessions: {
        async issueForActiveBrowserSession(p) {
          if (
            p.accountId !== principal.accountId ||
            p.sessionId !== principal.sessionId
          )
            return null;
          const accessToken = "gx-lab-native." + random();
          issued.set(accessToken, native);
          return { accessToken, expiresInSeconds: 60 };
        },
        async revokeCurrentNativeSession(p) {
          for (const [k, v] of issued)
            if (v.accountId === p.accountId && v.sessionId === p.sessionId)
              issued.delete(k);
        },
      },
    },
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const req = (
    method: "GET" | "POST",
    url: string,
    payload?: string,
    headers: Record<string, string> = {},
  ) =>
    app.inject({
      method,
      url,
      payload,
      headers: { host: authority, ...headers },
    });
  const post = (
    url: string,
    obj: object,
    headers: Record<string, string> = {},
  ) =>
    req("POST", url, JSON.stringify(obj), {
      "content-type": "application/json",
      ...headers,
    });
  const postForm = (
    url: string,
    body: Record<string, string>,
    cookie: string,
    origin = LAB_ORIGIN,
  ) =>
    req("POST", url, new URLSearchParams(body).toString(), {
      "content-type": "application/x-www-form-urlencoded",
      cookie,
      origin,
    });
  const verifier = random(),
    request = {
      client_id: DESKTOP_CLIENT_ID,
      redirect_uri: callback,
      state: random(),
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    };
  return {
    app,
    time,
    state,
    req,
    post,
    postForm,
    request,
    verifier,
    loginSyntheticAccount,
    isActiveBrowserSession,
    issued,
  };
}
const field = (name: string, body: string) =>
  new RegExp('name="' + name + '" value="([A-Za-z0-9_-]{43})"').exec(
    body,
  )?.[1] ?? "";

describe("isolated Account HTTPS browser portal composition", () => {
  let app: NestFastifyApplication | undefined;
  afterEach(async () => {
    await app?.close();
  });
  it("authenticates explicitly, only POSTs state/code to the exact app listener, exchanges/revokes the native bearer", async () => {
    const f = await fixture();
    app = f.app;
    expect(
      (await f.post(root + "/start", f.request, { origin: LAB_ORIGIN }))
        .statusCode,
    ).toBe(403);
    expect(
      (await f.post(root + "/start", f.request, { host: "localhost:38443" }))
        .statusCode,
    ).toBe(400);
    const started = await f.post(root + "/start", f.request);
    expect(started.statusCode).toBe(201);
    const { browser_url, verification_code } = started.json<{
      browser_url: string;
      verification_code: string;
    }>();
    expect(verification_code).toMatch(/^\d{8}$/);
    const url = new URL(browser_url);
    expect(url.origin).toBe(LAB_ORIGIN);
    expect(url.pathname).toMatch(
      /^\/auth\/native\/browser\/[A-Za-z0-9_-]{43}$/,
    );
    expect(url.search).toBe("");
    expect(browser_url).not.toContain(f.request.state);
    expect(browser_url).not.toContain(f.verifier);
    expect(f.loginSyntheticAccount).not.toHaveBeenCalled();
    const page = await f.req("GET", url.pathname);
    expect(page.statusCode).toBe(200);
    expect(page.headers["referrer-policy"]).toBe("origin");
    expect(page.payload).toContain(verification_code);
    expect(page.payload).not.toContain(f.request.state);
    const setCookie = page.headers["set-cookie"];
    if (typeof setCookie !== "string")
      throw new Error("expected portal browser binder");
    expect(setCookie).toContain(
      "Secure; HttpOnly; SameSite=Strict; Path=/auth/native/browser;",
    );
    const cookie = setCookie.split(";")[0];
    expect((await f.req("GET", url.pathname)).statusCode).toBe(404);
    const csrf = field("csrf", page.payload);
    expect(
      (
        await f.postForm(
          url.pathname + "/login",
          { csrf },
          cookie,
          "https://different.example.test",
        )
      ).statusCode,
    ).toBe(404);
    const login = await f.postForm(url.pathname + "/login", { csrf }, cookie);
    expect(login.statusCode).toBe(303);
    expect(login.headers.location).toBe(url.pathname);
    expect(f.loginSyntheticAccount).toHaveBeenCalledTimes(1);
    const approvePage = await f.req("GET", url.pathname, undefined, { cookie });
    const decisionCSRF = field("csrf", approvePage.payload);
    expect(decisionCSRF).not.toBe(csrf);
    expect(
      (
        await f.postForm(
          url.pathname + "/decision",
          { csrf, decision: "approve" },
          cookie,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await f.post(
          root + "/authorize",
          { ...f.request, decision: "approve" },
          { origin: LAB_ORIGIN, cookie },
        )
      ).statusCode,
    ).toBe(404);
    const approval = await f.postForm(
      url.pathname + "/decision",
      { csrf: decisionCSRF, decision: "approve" },
      cookie,
    );
    expect(approval.statusCode).toBe(200);
    expect(approval.headers["referrer-policy"]).toBe("origin");
    expect(approval.headers["content-security-policy"]).toContain(
      "form-action " + callback,
    );
    expect(approval.payload).toContain(
      '<form method="post" action="' + callback + '">',
    );
    const code = field("code", approval.payload),
      state = field("state", approval.payload);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(state).toBe(f.request.state);
    expect(approval.payload).not.toContain(f.verifier);
    expect(f.isActiveBrowserSession).toHaveBeenCalledTimes(1);
    expect(
      (
        await f.postForm(
          url.pathname + "/decision",
          { csrf: decisionCSRF, decision: "approve" },
          cookie,
        )
      ).statusCode,
    ).toBe(404);
    const dto = {
      grant_type: "authorization_code",
      client_id: DESKTOP_CLIENT_ID,
      redirect_uri: callback,
      code,
      state,
      code_verifier: f.verifier,
    };
    expect(
      (await f.post(root + "/exchange", { ...dto, code_verifier: random() }))
        .statusCode,
    ).toBe(400);
    const exchange = await f.post(root + "/exchange", dto);
    expect(exchange.statusCode).toBe(200);
    const bearer = exchange.json<{ access_token: string }>().access_token;
    const headers = { authorization: "Bearer " + bearer };
    expect(
      await (await f.req("GET", root + "/session", undefined, headers)).json(),
    ).toEqual({ account_id: 41, session_id: native.sessionId });
    expect((await f.post(root + "/exchange", dto)).statusCode).toBe(400);
    expect((await f.post(root + "/revoke", {}, headers)).statusCode).toBe(204);
    expect(
      (await f.req("GET", root + "/session", undefined, headers)).statusCode,
    ).toBe(401);
    expect(f.issued.size).toBe(0);
  });

  it("denies expired attempts and obsolete parent sessions without issuing any code", async () => {
    const f = await fixture();
    app = f.app;
    const start = async () =>
      new URL(
        (await f.post(root + "/start", f.request)).json<{
          browser_url: string;
        }>().browser_url,
      ).pathname;
    const expired = await start();
    f.time.value = 2 * CODE_TTL_MS;
    expect((await f.req("GET", expired)).statusCode).toBe(404);
    const path = await start();
    const page = await f.req("GET", path);
    const header = page.headers["set-cookie"];
    if (typeof header !== "string") throw new Error("expected portal cookie");
    const cookie = header.split(";")[0];
    expect(
      (
        await f.postForm(
          path + "/login",
          { csrf: field("csrf", page.payload) },
          cookie,
        )
      ).statusCode,
    ).toBe(303);
    const approve = await f.req("GET", path, undefined, { cookie });
    f.isActiveBrowserSession.mockResolvedValueOnce(false);
    expect(
      (
        await f.postForm(
          path + "/decision",
          { csrf: field("csrf", approve.payload), decision: "approve" },
          cookie,
        )
      ).statusCode,
    ).toBe(404);
    expect(f.state.size).toBe(0);
    expect(f.issued.size).toBe(0);
  });
});
