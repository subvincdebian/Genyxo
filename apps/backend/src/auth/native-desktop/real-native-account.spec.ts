import {
  nativePageCss,
  nativePageScript,
  nativePageStyle,
} from "./native-page";
import {
  nativeConsentPage,
  nativeNoticePage,
} from "./native-workspace-consent";
import { createHash, randomBytes } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import {
  nativeConsentDecision,
  nativePageCss as siteNativePageCss,
  nativePageScript as siteNativePageScript,
} from "../../../../web/src/fsd/shared/server/native-handoff-policy";
import { AuthSession } from "../../users/auth-session.entity";
import {
  CANONICAL_NATIVE_ACCOUNT_ORIGIN as origin,
  NATIVE_ACCOUNT_PROTOCOL,
  REAL_NATIVE_ACCOUNT_IDENTITY,
  RealNativeAccountModule,
} from "./real-native-account.module";
import type { RealNativeAccountSessions } from "./real-native-account-sessions";
import type { RealNativeRedisState } from "./real-native-redis";

const root = "/auth/native";
const proxyHeaders = {
  host: "account-backend.internal",
  "x-forwarded-host": "genyxo.com",
};
const nativeHeaders = { ...proxyHeaders, "sec-fetch-mode": "cors" };
const nonce = () => randomBytes(32).toString("base64url");
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const field = (name: string, text: string) =>
  new RegExp('name="' + name + '" value="([A-Za-z0-9_-]{43})"').exec(
    text,
  )?.[1] ?? "";

function world() {
  const t = { now: 1_800_000_000_000 };
  const auth = new Map<
    string,
    {
      id: string;
      userId: number;
      sessionVersion: number;
      expiresAt: Date;
      revokedAt: Date | null;
      user: { id: number; sessionVersion: number };
    }
  >();
  const jwt = new JwtService({ secret: nonce() });
  const findOne = jest.fn(
    async (
      _entity: typeof AuthSession,
      criteria: { where: { id: string; userId: number } },
    ) => {
      const s = auth.get(criteria.where.id);
      return s?.userId === criteria.where.userId ? s : null;
    },
  );
  const createQueryRunner = jest.fn().mockReturnValue({
    async connect() {},
    async release() {},
    manager: { findOne },
  });
  const browser = (accountId = 7, version = 2) => {
    const exp = Math.floor(t.now / 1000) + 1800;
    const cookie = jwt.sign(
      {
        sub: accountId,
        sessionVersion: version,
        exp,
        iat: Math.floor(t.now / 1000),
        jti: nonce(),
      },
      { algorithm: "HS256" },
    );
    auth.set(digest(cookie), {
      id: digest(cookie),
      userId: accountId,
      sessionVersion: version,
      expiresAt: new Date(exp * 1000),
      revokedAt: null,
      user: { id: accountId, sessionVersion: version },
    });
    return cookie;
  };
  const data = new Map<string, { v: string; until: number }>();
  const read = (key: string) => {
    const entry = data.get(key);
    return entry && entry.until > t.now ? entry : null;
  };
  const redis = {
    get: jest.fn(async (k: string) => read(k)?.v ?? null),
    set: jest.fn(
      async (k: string, v: string, _px: string, ttl: number, nx?: string) => {
        if (nx && read(k)) return null;
        data.set(k, { v, until: t.now + ttl });
        return "OK";
      },
    ),
    eval: jest.fn(
      async (
        script: string,
        _keyCount: number,
        key: string,
        arg: string | number,
        limit?: number,
      ) => {
        if (script.includes("INCR")) {
          const entry = read(key);
          const count = Number(entry?.v ?? 0) + 1;
          data.set(key, {
            v: String(count),
            until: entry?.until ?? t.now + Number(arg),
          });
          return count <= Number(limit) ? 1 : 0;
        }
        if (read(key)?.v !== arg) return 0;
        return data.delete(key) ? 1 : 0;
      },
    ),
  };
  const csrfKey = randomBytes(32);
  const options = {
    realNativeAccount: true,
    consentIngress: "verified-canonical-site-bff",
    origin,
    jwt,
    primaryAccount: { createQueryRunner },
    redis: redis as unknown as ConstructorParameters<
      typeof RealNativeRedisState
    >[0],
    consentCsrfKey: csrfKey,
    now: () => t.now,
  } as const;
  return { options, t, redis, data, auth, browser, createQueryRunner, findOne };
}

async function listen(mod = RealNativeAccountModule.register()) {
  const test = await Test.createTestingModule({ imports: [mod] }).compile();
  const app = test.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

function http(app: NestFastifyApplication) {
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
      headers: { ...proxyHeaders, ...headers },
    });
  const get = (url: string, headers?: Record<string, string>) =>
    req("GET", url, undefined, headers);
  const post = (
    url: string,
    input: object,
    headers: Record<string, string> = {},
  ) =>
    req("POST", url, JSON.stringify(input), {
      ...nativeHeaders,
      "content-type": "application/json",
      ...headers,
    });
  const decide = (
    url: string,
    cookie: string,
    csrf: string,
    decision = "approve",
    from = origin,
  ) =>
    req("POST", url, new URLSearchParams({ csrf, decision }).toString(), {
      "content-type": "application/x-www-form-urlencoded",
      "sec-fetch-site": "same-origin",
      origin: from,
      cookie: "gx_session=" + cookie,
    });
  return { get, post, decide };
}
const input = () => {
  const verifier = nonce();
  return {
    verifier,
    dto: {
      client_id: "genyxo-desktop",
      redirect_uri: "http://127.0.0.1:51033/oauth/native/callback",
      state: nonce(),
      code_challenge: digestBase64(verifier),
      code_challenge_method: "S256",
    },
  };
};
const digestBase64 = (s: string) =>
  createHash("sha256").update(s).digest("base64url");
function backendPath(browserUrl: string) {
  const url = new URL(browserUrl);
  expect(url.origin).toBe(origin);
  expect(url.pathname).toMatch(
    /^\/api\/auth\/native\/browser\/[A-Za-z0-9_-]{43}$/,
  );
  expect(url.search + url.hash).toBe("");
  return url.pathname.slice(4);
}

describe("native sign-in pages", () => {
  const consent = (language: string, extra: string[] = []) =>
    nativeConsentPage({
      action: "/decision",
      verification: "12345678",
      approve: { decision: "approve", csrf: "a" },
      deny: { decision: "deny", csrf: "b" },
      extra: extra.map((decision) => ({ decision, csrf: "c" })),
      language,
    });

  it.each([
    ["uk-UA,uk;q=0.9", "uk"],
    ["de", "de"],
    ["es-MX", "es"],
    ["fr", "fr"],
    ["be", "ru"],
    ["ja,pl", "en"],
  ])("shows every page in the language of %s", (accepted, lang) => {
    for (const page of [
      consent(accepted),
      nativeNoticePage("expired", "/retry", accepted),
      nativeNoticePage("incomplete", "/retry", accepted),
      nativeNoticePage("closed", "/retry", accepted),
    ]) {
      expect(page).toContain(`<html lang="${lang}">`);
      expect(page).not.toContain("undefined");
      expect(page.match(/<script/g)).toHaveLength(1);
      expect(page).toContain(`<script>${nativePageScript}</script>`);
    }
  });

  it("lets a person continue from every notice", () => {
    const retry = 'class="button primary only" href="/retry"';
    expect(nativeNoticePage("closed", "/retry", "en")).toContain(retry);
    expect(nativeNoticePage("incomplete", "/retry", "en")).toContain(retry);
    expect(nativeNoticePage("expired", "/retry", "en")).toContain(
      'class="button only" href="/"',
    );
  });

  it("offers every extra access separately and uses the same style as the site", () => {
    const extra = [
      "approve-history",
      "approve-profile",
      "approve-profile-name-write",
      "approve-usage",
      "approve-history-profile",
      "approve-history-usage",
    ];
    const page = consent("en", extra);
    expect(page.match(/<button/g)).toHaveLength(2 + extra.length);
    expect(nativePageCss).toBe(siteNativePageCss);
    expect(nativePageScript).toBe(siteNativePageScript);
  });
});

describe("opt-in real Account Nest entrypoint (two local replicas, isolated fakes)", () => {
  const apps: NestFastifyApplication[] = [];
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()));
  });
  async function one(mod = RealNativeAccountModule.register()) {
    const a = await listen(mod);
    apps.push(a);
    return { app: a, ...http(a) };
  }

  it("does not enable default routes; explicitly pinned ingress and independent secret are required", async () => {
    const w = world();
    const no = await one();
    expect((await no.get(root + "/capabilities")).statusCode).toBe(404);
    for (const bad of [
      { origin: "https://www.genyxo.com" },
      { consentIngress: "unverified" },
      { consentCsrfKey: Buffer.alloc(10) },
    ]) {
      expect(() =>
        RealNativeAccountModule.register({
          ...w.options,
          ...bad,
        } as typeof w.options),
      ).toThrow();
    }
    expect(w.redis.get).not.toHaveBeenCalled();
    expect(w.findOne).not.toHaveBeenCalled();
  });

  it("uses normal web sign-in in place, authenticated consent, atomic exchange and shared upstream revocation", async () => {
    const w = world();
    const [a, b] = await Promise.all([
      one(RealNativeAccountModule.register(w.options)),
      one(RealNativeAccountModule.register(w.options)),
    ]);
    expect(
      a.app.get<RealNativeAccountSessions>(REAL_NATIVE_ACCOUNT_IDENTITY),
    ).toBeDefined();
    expect(
      (await a.get(root + "/capabilities", { ...nativeHeaders })).json(),
    ).toEqual({ protocol: NATIVE_ACCOUNT_PROTOCOL });
    expect(
      (
        await a.get(root + "/capabilities", {
          "x-forwarded-host": "different.invalid",
        })
      ).statusCode,
    ).toBe(404);
    const { dto, verifier } = input();
    const start = await a.post(root + "/start", dto);
    expect(start.statusCode).toBe(201);
    const { browser_url, verification_code } = start.json<{
      browser_url: string;
      verification_code: string;
    }>();
    const path = backendPath(browser_url);
    expect(verification_code).toMatch(/^\d{8}$/);
    expect(browser_url).not.toContain(dto.state);
    expect(browser_url).not.toContain(verifier);
    const unauth = await b.get(path);
    expect(unauth.statusCode).toBe(303);
    expect(unauth.headers.location).toBe(
      "/sign-in?next=" + encodeURIComponent("/api" + path + "/resume"),
    );
    expect(unauth.headers["cache-control"]).toBe("private, no-store");
    expect(unauth.headers["referrer-policy"]).toBe("no-referrer");
    expect(unauth.payload).not.toContain(dto.state);
    expect(unauth.headers.location).not.toContain(dto.state);
    expect(unauth.headers.location).not.toContain(verifier);
    const noSession = await b.get(path + "/resume");
    expect(noSession.statusCode).toBe(401);
    expect(noSession.headers.location).toBeUndefined();
    expect(noSession.payload).toContain("Go back to Genyxo Desktop");
    const cookie = w.browser();
    const signedHeaders = { cookie: "gx_session=" + cookie };
    const page = await b.get(path + "/resume", signedHeaders);
    const existing = await b.get(path, signedHeaders);
    expect(page.statusCode).toBe(200);
    expect(page.payload).toBe(existing.payload);
    expect(page.payload).toContain(verification_code);
    expect(page.payload).not.toContain(dto.state);
    expect(page.headers["referrer-policy"]).toBe("origin");
    const csrf = field("csrf", page.payload);
    expect(
      (
        await a.decide(
          path + "/decision",
          cookie,
          csrf,
          "approve",
          "https://other.invalid",
        )
      ).statusCode,
    ).toBe(403);
    expect(
      (await a.decide(path + "/decision", w.browser(8), csrf)).statusCode,
    ).toBe(403);
    expect(
      (await a.decide(path + "/decision", w.browser(7), csrf)).statusCode,
    ).toBe(403);
    const results = await Promise.all([
      a.decide(path + "/decision", cookie, csrf),
      b.decide(path + "/decision", cookie, csrf),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 404]);
    const approved = results.find((r) => r.statusCode === 200)!;
    const consumed = await b.get(path + "/resume", signedHeaders);
    expect(consumed.statusCode).toBe(410);
    expect(consumed.headers.location).toBeUndefined();
    expect(consumed.payload).not.toContain(dto.state);
    expect(approved.headers["content-security-policy"]).toBe(
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action " +
        dto.redirect_uri,
    );
    expect(approved.headers["referrer-policy"]).toBe("origin");
    expect(approved.payload).toContain(
      '<form method="post" action="' + dto.redirect_uri + '">',
    );
    expect(approved.payload).not.toContain(verifier);
    const exchange = {
      grant_type: "authorization_code",
      client_id: dto.client_id,
      redirect_uri: dto.redirect_uri,
      code: field("code", approved.payload),
      state: field("state", approved.payload),
      code_verifier: verifier,
    };
    expect(exchange.state).toBe(dto.state);
    expect(
      (
        await b.post(root + "/exchange", {
          ...exchange,
          code_verifier: nonce(),
        })
      ).statusCode,
    ).toBe(400);
    const tokens = await Promise.all([
      a.post(root + "/exchange", exchange),
      b.post(root + "/exchange", exchange),
    ]);
    expect(tokens.map((r) => r.statusCode).sort()).toEqual([200, 400]);
    const bearer = tokens
      .find((r) => r.statusCode === 200)!
      .json<{ access_token: string; expires_in: number }>();
    expect(bearer.access_token).toMatch(/^gx-native\.[A-Za-z0-9_-]{43}$/);
    expect(bearer.expires_in).toBe(900);
    expect(JSON.stringify([...w.data])).not.toContain(bearer.access_token);
    expect(JSON.stringify([...w.data])).not.toContain(cookie);
    const headers = {
      ...nativeHeaders,
      authorization: "Bearer " + bearer.access_token,
    };
    expect((await b.get(root + "/session", headers)).json()).toEqual({
      account_id: 7,
      session_id: "native:" + digest(bearer.access_token),
    });
    expect(
      (
        await b.get(root + "/session", {
          ...headers,
          cookie: "gx_session=" + cookie,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await b.get(root + "/session", {
          ...headers,
          "sec-fetch-site": "same-origin",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await b.get(root + "/session", {
          ...headers,
          authorization: "Bearer " + cookie,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await b.get(root + "/session", {
          ...headers,
          authorization: "Bearer gx-lab-native." + nonce(),
        })
      ).statusCode,
    ).toBe(401);
    expect((await b.post(root + "/revoke", {}, headers)).statusCode).toBe(204);
    expect((await a.get(root + "/session", headers)).statusCode).toBe(401);
    expect(w.createQueryRunner).toHaveBeenCalledWith("master");
    expect(w.findOne).toHaveBeenCalledWith(
      AuthSession,
      expect.objectContaining({
        where: { id: digest(cookie), userId: 7 },
        relationLoadStrategy: "join",
      }),
    );
  });

  it("requires a separate offered and selected history form and preserves the login-only path", async () => {
    const w = world();
    const baseline = await one(RealNativeAccountModule.register(w.options));
    const scoped = await one(
      RealNativeAccountModule.register({
        ...w.options,
        offerPersonalHistory: true,
      }),
    );
    const cookie = w.browser();
    const issuer = scoped.app.get<RealNativeAccountSessions>(
      REAL_NATIVE_ACCOUNT_IDENTITY,
    );
    async function attempt(offer: boolean) {
      const { dto, verifier } = input();
      const start = await (offer ? scoped : baseline).post(
        root + "/start",
        dto,
      );
      const path = backendPath(start.json().browser_url);
      const page = await scoped.get(path, { cookie: "gx_session=" + cookie });
      const forms = [
        ...page.payload.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g),
      ].map(([html]) => html);
      const csrfOf = (decision: string) =>
        field(
          "csrf",
          forms.find((html) => html.includes(`data-decision="${decision}"`)) ??
            "",
        );
      const login = csrfOf("approve");
      const extended = csrfOf("approve-history");
      expect(!!extended).toBe(offer);
      expect(page.payload.includes('value="approve-history"')).toBe(offer);
      return { path, dto, verifier, login, extended };
    }
    const old = await attempt(false);
    expect(
      (
        await scoped.decide(
          old.path + "/decision",
          cookie,
          old.login,
          "approve-history",
        )
      ).statusCode,
    ).toBe(403);
    for (const allow of [false, true]) {
      const { path, dto, verifier, login, extended } = await attempt(true);
      const decision = path + "/decision";
      expect(extended).not.toBe(login);
      expect(
        (await scoped.decide(decision, cookie, login, "approve-history"))
          .statusCode,
      ).toBe(403);
      expect(
        (await scoped.decide(decision, cookie, extended, "approve")).statusCode,
      ).toBe(403);
      expect(
        (await baseline.decide(decision, cookie, extended, "approve-history"))
          .statusCode,
      ).toBe(403);
      const approved = await scoped.decide(
        decision,
        cookie,
        allow ? extended : login,
        allow ? "approve-history" : "approve",
      );
      expect(approved.statusCode).toBe(200);
      const issued = await scoped.post(root + "/exchange", {
        grant_type: "authorization_code",
        client_id: dto.client_id,
        redirect_uri: dto.redirect_uri,
        state: dto.state,
        code: field("code", approved.payload),
        code_verifier: verifier,
      });
      expect(issued.statusCode).toBe(200);
      const token = issued.json().access_token as string;
      const who = await issuer.fromNativeBearer(token);
      expect(who).not.toBeNull();
      const grant = await issuer.readEffectiveScope(who!);
      if (allow)
        expect(grant?.scope).toEqual({ kind: "personal", projectId: null });
      else expect(grant).toBeNull();
      expect(
        (
          await scoped.post(
            root + "/revoke",
            {},
            { authorization: "Bearer " + token },
          )
        ).statusCode,
      ).toBe(204);
      expect(await issuer.readEffectiveScope(who!)).toBeNull();
    }
  });

  it.each([
    ["approve", false, false, false],
    ["approve-history", true, false, false],
    ["approve-profile", false, true, false],
    ["approve-usage", false, true, true],
    ["approve-history-profile", true, true, false],
    ["approve-history-usage", true, true, true],
  ] as const)(
    "keeps the %s grant exactly scoped",
    async (decision, history, profile, usage) => {
      const w = world();
      const a = await one(
        RealNativeAccountModule.register({
          ...w.options,
          offerPersonalHistory: true,
          offerProfile: true,
        }),
      );
      const b = await one(
        RealNativeAccountModule.register({
          ...w.options,
          offerPersonalHistory: true,
        }),
      );
      const { dto, verifier } = input();
      const start = await a.post(root + "/start", dto);
      const path = backendPath(start.json().browser_url);
      const cookie = w.browser();
      const page = await a.get(path, { cookie: "gx_session=" + cookie });
      const csrfFor = (value: string) => {
        const form = [
          ...page.payload.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g),
        ].find(([html]) => html.includes('value="' + value + '"'))?.[0];
        return field("csrf", form ?? "");
      };
      const csrf = csrfFor(decision);
      expect(csrf).toMatch(/^[A-Za-z0-9_-]{43}$/);
      if (profile) {
        expect(
          (
            await a.decide(
              path + "/decision",
              cookie,
              csrfFor("approve-history"),
              decision,
            )
          ).statusCode,
        ).toBe(403);
        expect(
          (await b.decide(path + "/decision", cookie, csrf, decision))
            .statusCode,
        ).toBe(403);
        expect(
          (await a.decide(path + "/decision", w.browser(999), csrf, decision))
            .statusCode,
        ).toBe(403);
      }
      const approved = await a.decide(
        path + "/decision",
        cookie,
        csrf,
        decision,
      );
      expect(approved.statusCode).toBe(200);
      const exchange = await b.post(root + "/exchange", {
        grant_type: "authorization_code",
        client_id: dto.client_id,
        redirect_uri: dto.redirect_uri,
        state: dto.state,
        code: field("code", approved.payload),
        code_verifier: verifier,
      });
      expect(exchange.statusCode).toBe(200);
      const issuer = a.app.get<RealNativeAccountSessions>(
        REAL_NATIVE_ACCOUNT_IDENTITY,
      );
      const p = await issuer.fromNativeBearer(exchange.json().access_token);
      expect(p).not.toBeNull();
      expect(Boolean(await issuer.readEffectiveScope(p!))).toBe(history);
      expect(await issuer.permitsProfileRead(p!, "profile")).toBe(profile);
      expect(await issuer.permitsProfileRead(p!, "usage")).toBe(usage);
    },
  );

  it("requires separate explicit display-name write consent and revokes it without widening older readers", async () => {
    const w = world();
    const read = await one(
      RealNativeAccountModule.register({
        ...w.options,
        offerPersonalHistory: true,
        offerProfile: true,
      }),
    );
    const write = await one(
      RealNativeAccountModule.register({
        ...w.options,
        offerPersonalHistory: true,
        offerProfile: true,
        offerDisplayNameWrite: true,
      }),
    );
    const issuer = write.app.get<RealNativeAccountSessions>(
      REAL_NATIVE_ACCOUNT_IDENTITY,
    );
    const oldIssuer = read.app.get<RealNativeAccountSessions>(
      REAL_NATIVE_ACCOUNT_IDENTITY,
    );
    const cookie = w.browser();
    async function attempt(source: typeof read) {
      const { dto, verifier } = input();
      const start = await source.post(root + "/start", dto);
      const path = backendPath(start.json().browser_url);
      const page = await write.get(path, { cookie: "gx_session=" + cookie });
      const csrfFor = (name: string) =>
        field(
          "csrf",
          [...page.payload.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].find(
            ([html]) => html.includes('value="' + name + '"'),
          )?.[0] ?? "",
        );
      return { dto, verifier, path: path + "/decision", csrfFor };
    }
    const old = await attempt(read);
    expect(old.csrfFor("approve-profile-name-write")).toBe("");
    expect(
      (
        await write.decide(
          old.path,
          cookie,
          old.csrfFor("approve-profile"),
          "approve-profile-name-write",
        )
      ).statusCode,
    ).toBe(403);
    async function issue(choice: string) {
      const a = await attempt(write);
      const writeCsrf = a.csrfFor("approve-profile-name-write");
      expect(writeCsrf).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(
        (
          await write.decide(
            a.path,
            cookie,
            a.csrfFor("approve-profile"),
            "approve-profile-name-write",
          )
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await read.decide(
            a.path,
            cookie,
            writeCsrf,
            "approve-profile-name-write",
          )
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await write.decide(
            a.path,
            w.browser(999),
            writeCsrf,
            "approve-profile-name-write",
          )
        ).statusCode,
      ).toBe(403);
      const approved = await write.decide(
        a.path,
        cookie,
        a.csrfFor(choice),
        choice,
      );
      expect(approved.statusCode).toBe(200);
      const exchange = await write.post(root + "/exchange", {
        grant_type: "authorization_code",
        client_id: a.dto.client_id,
        redirect_uri: a.dto.redirect_uri,
        state: a.dto.state,
        code: field("code", approved.payload),
        code_verifier: a.verifier,
      });
      expect(exchange.statusCode).toBe(200);
      const token = exchange.json().access_token as string;
      const p = await issuer.fromNativeBearer(token);
      expect(p).not.toBeNull();
      return { token, p: p! };
    }
    for (const choice of [
      "approve",
      "approve-profile",
      "approve-history-usage",
    ]) {
      const { p } = await issue(choice);
      expect(await issuer.readDisplayNamePermission(p)).toBeNull();
    }
    const { token, p } = await issue("approve-profile-name-write");
    expect(await issuer.permitsProfileRead(p, "profile")).toBe(true);
    expect(await issuer.permitsProfileRead(p, "usage")).toBe(false);
    expect(await issuer.readEffectiveScope(p)).toBeNull();
    const proof = await issuer.readDisplayNamePermission(p);
    expect(proof).not.toBeNull();
    expect(await oldIssuer.readDisplayNamePermission(p)).toBeNull();
    expect(await issuer.stillAllowsDisplayNameWrite(proof!)).toBe(true);
    expect(
      await issuer.stillAllowsDisplayNameWrite({
        ...proof!,
        parentSessionVersion: 987,
      }),
    ).toBe(false);
    expect(
      (
        await read.post(
          root + "/revoke",
          {},
          { authorization: "Bearer " + token },
        )
      ).statusCode,
    ).toBe(204);
    expect(await issuer.stillAllowsDisplayNameWrite(proof!)).toBe(false);
  });

  it.each(["approve", "approve-history", "deny"] as const)(
    "carries actual %s consent through the exact Web BFF policy",
    async (decision) => {
      const w = world();
      const a = await one(
        RealNativeAccountModule.register({
          ...w.options,
          offerPersonalHistory: true,
        }),
      );
      const { dto } = input();
      const start = await a.post(root + "/start", dto);
      expect(start.statusCode).toBe(201);
      const browserUrl = start.json<{ browser_url: string }>().browser_url;
      const path = backendPath(browserUrl);
      const cookie = "gx_session=" + w.browser();
      const consent = await a.get(path, { cookie });
      const source =
        decision === "approve-history"
          ? consent.payload.split('data-decision="approve-history"')[1]
          : consent.payload;
      const csrf = field("csrf", source);
      expect(csrf).toMatch(/^[A-Za-z0-9_-]{43}$/);
      let upstream: { body: string; headers: Headers } | undefined;
      const approved = await nativeConsentDecision(
        new Request(browserUrl + "/decision", {
          method: "POST",
          headers: {
            host: "genyxo.com",
            origin,
            cookie,
            "sec-fetch-site": "same-origin",
          },
          body: new URLSearchParams({ csrf, decision }),
        }),
        async (request) => {
          const incoming = new URL(request.url);
          const emitted = await a.app.inject({
            method: "POST",
            url: incoming.pathname.slice("/api".length),
            payload: await request.text(),
            headers: {
              ...Object.fromEntries(request.headers),
              ...proxyHeaders,
            },
          });
          const headers = new Headers();
          for (const [name, value] of Object.entries(emitted.headers)) {
            if (Array.isArray(value)) {
              for (const part of value) headers.append(name, String(part));
            } else if (value !== undefined) {
              headers.append(name, String(value));
            }
          }
          upstream = { body: emitted.payload, headers };
          return new Response(emitted.payload, {
            status: emitted.statusCode,
            headers,
          });
        },
      );
      if (!upstream)
        throw new Error("BFF did not call the real consent controller");
      expect(approved.status).toBe(200);
      expect(approved.headers.get("content-type")).toBe(
        "text/html; charset=utf-8",
      );
      expect(approved.headers.get("cache-control")).toBe("private, no-store");
      expect(approved.headers.has("set-cookie")).toBe(false);
      for (const header of [
        "content-security-policy",
        "referrer-policy",
        "x-frame-options",
        "x-content-type-options",
      ]) {
        const own = upstream.headers.get(header);
        expect(approved.headers.get(header)).toBe(
          header === "content-security-policy" ? own + nativePageStyle : own,
        );
      }
      const output = await approved.text();
      expect(output).toContain("<main>");
      expect(output).toContain(nativePageCss);
      for (const name of ["code", "state"])
        expect(field(name, output)).toBe(field(name, upstream.body));
      if (decision !== "deny") {
        expect(approved.headers.get("content-security-policy")).toContain(
          "form-action " + dto.redirect_uri,
        );
        expect(approved.headers.get("referrer-policy")).toBe("origin");
        expect(field("code", output)).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(field("state", output)).toBe(dto.state);
      } else {
        expect(approved.headers.get("content-security-policy")).toContain(
          "form-action 'none'",
        );
        expect(approved.headers.get("referrer-policy")).toBe("no-referrer");
        expect(output).not.toContain("<form");
        expect(field("code", output)).toBe("");
      }
    },
  );

  it("checks authoritative expiry, version and browser logout on every native read", async () => {
    const w = world();
    const a = await one(RealNativeAccountModule.register(w.options));
    const verifier = a.app.get<RealNativeAccountSessions>(
      REAL_NATIVE_ACCOUNT_IDENTITY,
    );
    const cookie = w.browser();
    const p = await verifier.fromBrowserCookie(cookie);
    if (!p) throw new Error("missing fixture web identity");
    const token = await verifier.issueForActiveBrowserSession(p);
    if (!token) throw new Error("missing fixture native identity");
    const headers = {
      ...nativeHeaders,
      authorization: "Bearer " + token.accessToken,
    };
    expect((await a.get(root + "/session", headers)).statusCode).toBe(200);
    const row = w.auth.get(digest(cookie))!;
    row.user.sessionVersion++;
    expect((await a.get(root + "/session", headers)).statusCode).toBe(401);
    row.user.sessionVersion--;
    row.revokedAt = new Date(w.t.now);
    expect((await a.get(root + "/session", headers)).statusCode).toBe(401);
    expect(await verifier.issueForActiveBrowserSession(p)).toBeNull();
    row.revokedAt = null;
    w.t.now += 900_000;
    expect((await a.get(root + "/session", headers)).statusCode).toBe(401);
  });

  it("tells only the waiting app about a cancelled sign-in", async () => {
    const w = world();
    const a = await one(RealNativeAccountModule.register(w.options));
    const { dto } = input();
    const start = await a.post(root + "/start", dto);
    const path = backendPath(start.json<{ browser_url: string }>().browser_url);
    const locator = path.split("/").at(-1)!;
    const ask = async (state = dto.state, action = "wait") =>
      (await a.post(root + "/wait", { locator, state, action })).json<{
        status: string;
      }>().status;
    expect(await ask()).toBe("pending");
    expect(await ask(nonce())).toBe("closed");
    expect(
      (await a.post(root + "/wait", { locator, state: dto.state })).statusCode,
    ).toBe(400);
    const cookie = w.browser();
    const page = await a.get(path, { cookie: "gx_session=" + cookie });
    const csrf = field("csrf", page.payload);
    expect(
      (await a.decide(path + "/decision", cookie, csrf, "deny")).statusCode,
    ).toBe(200);
    expect(await ask()).toBe("declined");
    expect(await ask(nonce())).toBe("closed");
    expect(JSON.stringify([...w.data])).not.toContain(dto.state);
  });

  it("keeps the sign-in open for a retry when the app stopped waiting", async () => {
    const w = world();
    const a = await one(RealNativeAccountModule.register(w.options));
    const { dto } = input();
    const start = await a.post(root + "/start", dto);
    const path = backendPath(start.json<{ browser_url: string }>().browser_url);
    const locator = path.split("/").at(-1)!;
    const tell = (action: string) =>
      a.post(root + "/wait", { locator, state: dto.state, action });
    const cookie = w.browser();
    const headers = { cookie: "gx_session=" + cookie };
    const csrf = field("csrf", (await a.get(path, headers)).payload);
    await tell("wait");
    w.t.now += 12_001;
    expect((await a.decide(path + "/decision", cookie, csrf)).statusCode).toBe(
      409,
    );
    const closed = await a.get(path, headers);
    expect(closed.statusCode).toBe(409);
    expect(closed.payload).toContain(`href="/api${path}"`);
    expect(closed.payload).not.toContain("<form");
    await tell("wait");
    expect((await a.get(path, headers)).statusCode).toBe(200);
    await tell("cancel");
    expect((await a.decide(path + "/decision", cookie, csrf)).statusCode).toBe(
      404,
    );
  });

  it("fails closed on Redis outage, expired/declined consent, and start saturation", async () => {
    const w = world(),
      a = await one(RealNativeAccountModule.register(w.options));
    const { dto } = input();
    w.redis.eval.mockRejectedValueOnce(
      new Error("hidden fixture storage error"),
    );
    const down = await a.post(root + "/start", dto);
    expect(down.statusCode).toBe(503);
    expect(down.payload).not.toContain("hidden fixture");
    const begin = async () =>
      backendPath(
        (await a.post(root + "/start", dto)).json<{ browser_url: string }>()
          .browser_url,
      );
    const expired = await begin();
    w.t.now += 599_000;
    expect((await a.get(expired + "/resume")).statusCode).toBe(401);
    w.t.now += 1_000;
    expect((await a.get(expired)).statusCode).toBe(404);
    const expiredReturn = await a.get(expired + "/resume");
    expect(expiredReturn.statusCode).toBe(410);
    expect(expiredReturn.headers.location).toBeUndefined();
    const declined = await begin(),
      cookie = w.browser();
    const consent = await a.get(declined, { cookie: "gx_session=" + cookie });
    const csrf = field("csrf", consent.payload);
    const deny = await a.decide(declined + "/decision", cookie, csrf, "deny");
    expect(deny.statusCode).toBe(200);
    expect(deny.payload).not.toContain('name="code"');
    expect(
      (await a.decide(declined + "/decision", cookie, csrf)).statusCode,
    ).toBe(404);
    for (let i = 0; i < 59; i++)
      expect((await a.post(root + "/start", dto)).statusCode).toBe(201);
    expect((await a.post(root + "/start", dto)).statusCode).toBe(429);
  });
});
