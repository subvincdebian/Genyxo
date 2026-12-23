import { randomBytes } from "node:crypto";
import { Module, VERSION_NEUTRAL, VersioningType } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { REAL_NATIVE_ACCOUNT_IDENTITY } from "../../auth/native-desktop/real-native-account.module";
import { nativeIngressProof } from "../../../../web/src/fsd/shared/server/native-ingress-proof";
import { nativeModelCatalog } from "./native-model-catalog";
import { PricingService } from "../pricing.service";
import { NativeProductModelsModule } from "./native-product-models.module";

jest.mock("../../auth/auth.module", () => {
  const { Module } =
    jest.requireActual<typeof import("@nestjs/common")>("@nestjs/common");
  class UnusedAuthModule {}
  Module({})(UnusedAuthModule);
  return { AuthModule: UnusedAuthModule };
});
const path = "/auth/native/models";
const origin = "https://genyxo.com";
const key = randomBytes(32).toString("base64url");
const token = "gx-native." + randomBytes(32).toString("base64url");
const principal = { accountId: 41, sessionId: "native:" + "b".repeat(64) };
const sessions = { fromNativeBearer: jest.fn() };
@Module({})
class TestAccount {}
const account = {
  module: TestAccount,
  providers: [{ provide: REAL_NATIVE_ACCOUNT_IDENTITY, useValue: sessions }],
  exports: [REAL_NATIVE_ACCOUNT_IDENTITY],
};
const env = {
  NODE_ENV: "test",
  MYSQLHOST: "mysql",
  MYSQLDATABASE: "genyxo_desktop_lab",
  REDISHOST: "redis",
  DB_TYPE: "mysql",
  FRONTEND_URL: origin,
  GENYXO_REAL_NATIVE_ACCOUNT: "1",
  GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
  GENYXO_NATIVE_BFF_KEY: key,
  GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL:
    randomBytes(32).toString("base64url"),
  JWT_SECRET: randomBytes(32).toString("base64url"),
};
const outer = process.env.GENYXO_NATIVE_BFF_KEY;
function headers(route = path) {
  const proof = nativeIngressProof(
    new Request(origin + "/api" + route, { headers: { host: "genyxo.com" } }),
  );
  return {
    "x-forwarded-host": "private-binding.fixture.invalid",
    "x-genyxo-native-ingress": proof || "unsigned",
    authorization: "Bearer " + token,
  };
}

describe("canonical native Account pricing catalog", () => {
  let app: NestFastifyApplication;
  const visited = jest.fn();
  beforeAll(async () => {
    process.env.GENYXO_NATIVE_BFF_KEY = key;
    const module = await Test.createTestingModule({
      imports: [NativeProductModelsModule.forAccount(account, env)],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    app.useGlobalInterceptors({
      intercept: (_context, next) => {
        visited();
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
    if (outer === undefined) delete process.env.GENYXO_NATIVE_BFF_KEY;
    else process.env.GENYXO_NATIVE_BFF_KEY = outer;
    if (app) await app.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    sessions.fromNativeBearer.mockResolvedValue(principal);
  });
  const get = (h: Record<string, string> = headers(), url = path) =>
    app.inject({ method: "GET", url, headers: h });
  it("returns real pricing without inference entitlements or write capabilities", async () => {
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json()).toEqual(nativeModelCatalog(new PricingService()));
    expect(res.json().models.length).toBeGreaterThan(0);
    expect(res.json().capabilities).toEqual({ stream: false, stop: false });
    expect(sessions.fromNativeBearer).toHaveBeenCalledWith(token);
    expect(visited).toHaveBeenCalledTimes(1);
    expect(
      (await app.inject({ method: "POST", url: path, headers: headers() }))
        .statusCode,
    ).toBe(404);
  });
  it("keeps the optional route absent when the canonical Account is disabled", () => {
    expect(
      NativeProductModelsModule.forAccount(account, {
        ...env,
        GENYXO_REAL_NATIVE_ACCOUNT: "0",
      }).controllers,
    ).toBeUndefined();
  });
  it("does not offer aliases or accept a proof scoped to a different route", async () => {
    expect((await get(headers("/auth/native/session"))).statusCode).toBe(404);
    expect((await get(headers(), path + "?foo=bar")).statusCode).toBe(404);
    expect((await get(headers(), "/v1" + path)).statusCode).toBe(404);
    expect(sessions.fromNativeBearer).not.toHaveBeenCalled();
    expect(visited).not.toHaveBeenCalled();
  });
  it("requires a current native Account; cookies/browser identity and scope are not substitutes", async () => {
    for (const h of [
      { ...headers(), authorization: "" },
      { ...headers(), cookie: "test=1" },
      { ...headers(), origin },
    ])
      expect((await get(h)).statusCode).toBe(401);
    expect((await get({ ...headers(), "x-project-id": "10" })).statusCode).toBe(
      404,
    );
    sessions.fromNativeBearer.mockResolvedValueOnce(null);
    expect((await get()).statusCode).toBe(401);
    sessions.fromNativeBearer.mockRejectedValueOnce(
      new Error("test-private-transport"),
    );
    const unavailable = await get();
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain("test-private");
    expect(visited).not.toHaveBeenCalled();
  });
});
