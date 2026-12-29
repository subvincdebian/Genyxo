import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Module, VERSION_NEUTRAL, VersioningType } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DataSource } from "typeorm";
import { REAL_NATIVE_ACCOUNT_IDENTITY } from "../../auth/native-desktop/real-native-account.module";
import { nativeIngressProof } from "../../../../web/src/fsd/shared/server/native-ingress-proof";
import {
  DETAIL_CHARACTERS,
  DETAIL_MESSAGES,
} from "./native-conversation-detail";
import { NativeConversationDetailModule } from "./native-conversation-detail.module";

jest.mock("../../auth/auth.module", () => {
  const { Module } =
    jest.requireActual<typeof import("@nestjs/common")>("@nestjs/common");
  class UnusedAuthModule {}
  Module({})(UnusedAuthModule);
  return { AuthModule: UnusedAuthModule };
});

const origin = "https://genyxo.com";
const key = randomBytes(32).toString("base64url");
const principal = { accountId: 41, sessionId: "native:" + "a".repeat(64) };
const evidence = { ...principal, scope: { kind: "personal", projectId: null } };
const publicId = "a1234567-aaaa-4aaa-8aaa-0123456789ab";
const path = "/auth/native/conversations/" + publicId;
const SCOPE = Symbol("fixtureAccountScope");
const env = {
  NODE_ENV: "test",
  MYSQLHOST: "mysql",
  MYSQLDATABASE: "genyxo_desktop_lab",
  REDISHOST: "redis",
  DB_TYPE: "mysql",
  FRONTEND_URL: origin,
  GENYXO_NATIVE_CONVERSATION_DETAIL: "1",
  GENYXO_REAL_NATIVE_ACCOUNT: "1",
  GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
  GENYXO_NATIVE_BFF_KEY: key,
  GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL:
    randomBytes(32).toString("base64url"),
  JWT_SECRET: randomBytes(32).toString("base64url"),
};
const token = "gx-native." + randomBytes(32).toString("base64url");
const saved = process.env.GENYXO_NATIVE_BFF_KEY;
beforeAll(() => {
  process.env.GENYXO_NATIVE_BFF_KEY = key;
});
afterAll(() => {
  if (saved === undefined) delete process.env.GENYXO_NATIVE_BFF_KEY;
  else process.env.GENYXO_NATIVE_BFF_KEY = saved;
});
function request(url: string, method = "GET") {
  return new Request(origin + "/api" + url, {
    method,
    headers: { host: "genyxo.com" },
  });
}
const headers = (url = path) => ({
  "x-forwarded-host": "private-binding.fixture.invalid",
  authorization: "Bearer " + token,
  "x-genyxo-native-ingress": nativeIngressProof(request(url)) || "unsigned",
  "sec-fetch-mode": "cors",
});

describe("native read-only personal conversation detail", () => {
  const db = new DatabaseSync(":memory:");
  const scope = { readEffectiveScope: jest.fn() };
  const identity = { fromNativeBearer: jest.fn() };
  const runner = {
    manager: {
      getRepository: () => ({
        find: async () => [
          {
            id: 1,
            publicId,
            userId: 41,
            projectId: null,
            archivedAt: null,
            title: "A real projection contract",
            lastActivityAt: new Date("2026-01-01T00:00:00Z"),
          },
        ],
      }),
    },
    connect: jest.fn(),
    release: jest.fn(),
    query: jest.fn(async (sql: string, params: (number | string)[]) =>
      db.prepare(sql).all(...params),
    ),
  };
  const visitedInterceptor = jest.fn();
  const primary = {
    isInitialized: true,
    options: { type: "mysql" },
    createQueryRunner: jest.fn(() => runner),
  };
  @Module({
    providers: [
      { provide: DataSource, useValue: primary },
      { provide: SCOPE, useValue: scope },
      { provide: REAL_NATIVE_ACCOUNT_IDENTITY, useValue: identity },
    ],
    exports: [DataSource, SCOPE, REAL_NATIVE_ACCOUNT_IDENTITY],
  })
  class Fixtures {}
  let app: NestFastifyApplication;
  beforeAll(async () => {
    db.exec(
      "CREATE TABLE conversation(id INTEGER PRIMARY KEY, publicId TEXT, userId INTEGER, projectId INTEGER, archivedAt TEXT, deletedAt TEXT);" +
        "CREATE TABLE messages(id INTEGER PRIMARY KEY, conversationId INTEGER, userId INTEGER, type TEXT, sender TEXT, alternativeToMessageId INTEGER, content TEXT, meta TEXT);",
    );
    const context = await Test.createTestingModule({
      imports: [
        NativeConversationDetailModule.register({
          imports: [Fixtures],
          personalScopeToken: SCOPE,
          env,
        }),
      ],
    }).compile();
    app = context.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    app.useGlobalInterceptors({
      intercept: (_context, next) => {
        visitedInterceptor();
        return next.handle();
      },
    });
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: [VERSION_NEUTRAL, "1"],
    });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(async () => {
    if (app) await app.close();
    db.close();
  });
  const get = (url = path, h = headers(url)) =>
    app.inject({ method: "GET", url, headers: h });
  const insertTurn = (
    i: number,
    userId = 41,
    type = "text",
    sender = "user",
    alt: number | null = null,
    body = "turn " + i,
  ) =>
    db
      .prepare(
        "INSERT INTO messages VALUES(?,1,?,?,?,?,?,'never-return-metadata')",
      )
      .run(i, userId, type, sender, alt, body);
  beforeEach(() => {
    jest.clearAllMocks();
    scope.readEffectiveScope.mockResolvedValue(evidence);
    identity.fromNativeBearer.mockResolvedValue(principal);
    db.exec("DELETE FROM messages; DELETE FROM conversation");
    db.prepare("INSERT INTO conversation VALUES(1,?,41,NULL,NULL,NULL)").run(
      publicId,
    );
  });
  it("has no controller before explicit detail and guarded Account opt-in", () => {
    expect(
      NativeConversationDetailModule.register().controllers,
    ).toBeUndefined();
    for (const override of [
      { GENYXO_NATIVE_CONVERSATION_DETAIL: "0" },
      { GENYXO_REAL_NATIVE_ACCOUNT: "0" },
      { GENYXO_NATIVE_BFF_KEY: "" },
      { DB_TYPE: "postgres" },
    ]) {
      expect(
        NativeConversationDetailModule.register({
          imports: [Fixtures],
          personalScopeToken: SCOPE,
          env: { ...env, ...override },
        }).controllers,
      ).toBeUndefined();
    }
  });
  it("exposes a neutral GET only on the exact canonical ingress", async () => {
    expect((await get()).json()).toEqual({
      version: 1,
      publicId,
      messages: [],
      hasEarlier: false,
    });
    expect(scope.readEffectiveScope).toHaveBeenCalledWith(principal);
    expect(primary.createQueryRunner).toHaveBeenCalledWith("master");
    expect(runner.release).toHaveBeenCalledTimes(1);
    for (const url of [
      "/v1" + path,
      path + "/",
      path + "?extra=1",
      path.toUpperCase(),
      path.replace(publicId, "1"),
    ]) {
      expect(nativeIngressProof(request(url))).toBeNull();
      expect((await get(url)).statusCode).toBe(404);
    }
    expect(
      (await get(path, { ...headers(), "x-genyxo-native-ingress": "" }))
        .statusCode,
    ).toBe(404);
    expect(nativeIngressProof(request(path, "POST"))).toBeNull();
    expect(
      (await app.inject({ method: "POST", url: path, headers: headers() }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "GET",
          url: path,
          headers: { ...headers(), "x-org-id": "fixture" },
        })
      ).statusCode,
    ).toBe(404);
    expect(visitedInterceptor).toHaveBeenCalledTimes(1);
    expect(primary.createQueryRunner).toHaveBeenCalledTimes(1);
  });
  it("serves the canonical list and detail under the same real native scope", async () => {
    const list = "/auth/native/conversations";
    expect((await get(list)).json()).toEqual({
      version: 1,
      conversations: [
        {
          publicId,
          title: "A real projection contract",
          lastActivityAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      hasMore: false,
    });
    scope.readEffectiveScope.mockResolvedValueOnce(null);
    expect((await get(list)).statusCode).toBe(403);
    expect((await get(list, headers(path))).statusCode).toBe(404);
    expect((await get(list + "/")).statusCode).toBe(404);
    identity.fromNativeBearer
      .mockResolvedValueOnce(principal)
      .mockResolvedValueOnce(null);
    expect((await get(list)).statusCode).toBe(401);
    expect(
      (await get(list, { ...headers(list), authorization: "" })).statusCode,
    ).toBe(401);
  });
  it("returns oldest-first recent bounded text only; excludes other owners, alternative turns and media", async () => {
    for (let n = 1; n <= DETAIL_MESSAGES + 1; n++) insertTurn(n);
    insertTurn(27, 99);
    insertTurn(28, 41, "video");
    insertTurn(29, 41, "text", "user", 1);
    insertTurn(
      30,
      41,
      "text",
      "bot",
      null,
      "😀".repeat(DETAIL_CHARACTERS + 100),
    );
    insertTurn(31, 41, "text", "user", null, "a\u202eb\n\tc");
    const result = await get();
    expect(result.statusCode).toBe(200);
    expect(result.headers["cache-control"]).toContain("no-store");
    const dto = result.json();
    expect(Object.keys(dto).sort()).toEqual([
      "hasEarlier",
      "messages",
      "publicId",
      "version",
    ]);
    expect(dto.hasEarlier).toBe(true);
    expect(dto.messages).toHaveLength(DETAIL_MESSAGES);
    expect(dto.messages[0]).toEqual({
      role: "user",
      text: "turn 4",
      truncated: false,
    });
    expect(dto.messages.at(-2)).toEqual({
      role: "assistant",
      text: "😀".repeat(DETAIL_CHARACTERS),
      truncated: true,
    });
    expect(dto.messages.at(-1)).toEqual({
      role: "user",
      text: "a b\n\tc",
      truncated: false,
    });
    expect(result.body).not.toContain("never-return-metadata");
  });
  it("treats unknown, foreign, project and archived as the same unavailable object", async () => {
    const absent = await get(path.replace(publicId, "b" + publicId.slice(1)));
    expect(absent.statusCode).toBe(404);
    for (const change of [
      "userId=99",
      "userId=41,projectId=1",
      "projectId=NULL,archivedAt='recent'",
    ]) {
      db.exec("UPDATE conversation SET " + change);
      const result = await get();
      expect(result.statusCode).toBe(404);
      expect(result.json()).toEqual(absent.json());
    }
  });
  it("requires live matching effective account and session before and after read; no surrogate scope", async () => {
    for (const invalid of [
      null,
      { ...evidence, accountId: 42 },
      { ...evidence, sessionId: "other" },
      {
        ...evidence,
        scope: { kind: "personal", projectId: null, tenant: "not-personal" },
      },
    ]) {
      scope.readEffectiveScope.mockResolvedValueOnce(invalid);
      expect((await get()).statusCode).toBe(404);
    }
    expect(primary.createQueryRunner).not.toHaveBeenCalled();
    scope.readEffectiveScope
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce(null);
    expect((await get()).statusCode).toBe(404);
    expect(runner.release).toHaveBeenCalledTimes(1);
  });
  it("never queries a mismatched or unavailable primary driver", async () => {
    try {
      primary.options.type = "postgres";
      expect((await get()).statusCode).toBe(503);
      primary.options.type = "mysql";
      primary.isInitialized = false;
      expect((await get()).statusCode).toBe(503);
      expect(primary.createQueryRunner).not.toHaveBeenCalled();
    } finally {
      primary.options.type = "mysql";
      primary.isInitialized = true;
    }
  });
  it("rejects browser identity and revoked sessions; unavailable authority/storage stays closed", async () => {
    expect(
      (
        await app.inject({
          method: "GET",
          url: path,
          headers: { ...headers(), cookie: "fixture=1" },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await get(path, { ...headers(), authorization: "" })).statusCode,
    ).toBe(401);
    expect(identity.fromNativeBearer).not.toHaveBeenCalled();
    identity.fromNativeBearer.mockResolvedValueOnce(null);
    expect((await get()).statusCode).toBe(401);
    identity.fromNativeBearer
      .mockResolvedValueOnce(principal)
      .mockResolvedValueOnce(null);
    expect((await get()).statusCode).toBe(401);
    scope.readEffectiveScope.mockRejectedValueOnce(Error("fixture"));
    expect((await get()).statusCode).toBe(503);
    runner.query.mockRejectedValueOnce(Error("fixture"));
    expect((await get()).statusCode).toBe(503);
    expect(runner.release).toHaveBeenCalledTimes(2);
  });
});
