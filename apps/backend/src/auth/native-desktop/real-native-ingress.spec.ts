import { createHmac, randomBytes } from "node:crypto";
import { RedisService } from "@liaoliaots/nestjs-redis";
import {
  Global,
  Module,
  VERSION_NEUTRAL,
  VersioningType,
} from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DataSource } from "typeorm";
import { nativeIngressProof } from "../../../../web/src/fsd/shared/server/native-ingress-proof";
import { nativeSiteBffRequest } from "./native-http.module";
import { RealNativeAccountModule } from "./real-native-account.module";
import {
  bindVerifiedNativeBffOrigin,
  nativeBffProofValid,
  readNativeAccountAppOptions,
  verifiedNativeBffOrigin,
} from "./real-native-ingress";

jest.mock("../auth.module", () => {
  const { Module } =
    jest.requireActual<typeof import("@nestjs/common")>("@nestjs/common");
  const { JwtService } =
    jest.requireActual<typeof import("@nestjs/jwt")>("@nestjs/jwt");
  class TenantIndependentAuthModule {}
  Module({ providers: [JwtService], exports: [JwtService] })(
    TenantIndependentAuthModule,
  );
  return { AuthModule: TenantIndependentAuthModule };
});

const origin = "https://genyxo.com";
const now = 1_800_000_000_000;
const key = randomBytes(32);
const locator = "A".repeat(43);
const request = (path: string, method = "GET", host = "genyxo.com") =>
  new Request(origin + path, { method, headers: { host } });
const backend = (
  originalUrl: string,
  proof: string | null,
  method = "GET",
  extra: Record<string, string> = {},
) => ({
  originalUrl,
  method,
  headers: {
    "x-forwarded-host": "genyxo.com",
    ...(proof ? { "x-genyxo-native-ingress": proof } : {}),
    ...extra,
  },
});

describe("guarded App native Account ingress", () => {
  const before = process.env.GENYXO_NATIVE_BFF_KEY;
  beforeEach(() => {
    process.env.GENYXO_NATIVE_BFF_KEY = key.toString("base64url");
  });
  afterEach(() => {
    if (before === undefined) delete process.env.GENYXO_NATIVE_BFF_KEY;
    else process.env.GENYXO_NATIVE_BFF_KEY = before;
  });

  it("signs the waiting check only as a POST", () => {
    const url = "/api/auth/native/wait";
    const proof = nativeIngressProof(request(url, "POST"), now);
    expect(
      nativeBffProofValid(backend(url.slice(4), proof, "POST"), key, now),
    ).toBe(true);
    expect(nativeIngressProof(request(url), now)).toBeNull();
  });

  it("accepts only canonical BFF-signed native route and rejects alias, query, stale proof and scope selectors", () => {
    const url = "/api/auth/native/browser/" + locator + "/decision";
    const proof = nativeIngressProof(request(url, "POST"), now);
    expect(proof).not.toBeNull();
    expect(
      nativeBffProofValid(backend(url.slice(4), proof, "POST"), key, now),
    ).toBe(true);
    for (const path of [
      "/v1" + url.slice(4),
      url.slice(4) + "?",
      url.slice(4) + "/",
      url.slice(4).toUpperCase(),
    ]) {
      expect(nativeBffProofValid(backend(path, proof, "POST"), key, now)).toBe(
        false,
      );
    }
    expect(
      nativeBffProofValid(backend(url.slice(4), proof, "GET"), key, now),
    ).toBe(false);
    expect(
      nativeBffProofValid(backend(url.slice(4), null, "POST"), key, now),
    ).toBe(false);
    expect(
      nativeBffProofValid(
        backend(url.slice(4), proof, "POST", { "x-org-id": "fixture" }),
        key,
        now,
      ),
    ).toBe(false);
    expect(
      nativeBffProofValid(
        backend(url.slice(4), proof, "POST", {
          host: "private-binding.fixture.invalid",
          "x-forwarded-host": "private-binding.fixture.invalid",
        }),
        key,
        now,
      ),
    ).toBe(true);
    expect(
      nativeBffProofValid(
        backend(url.slice(4), proof, "POST"),
        key,
        now + 31_000,
      ),
    ).toBe(false);
  });

  it("signs only the exact display name read and write reference and binds their methods", () => {
    const path = "/api/auth/native/profile/name";
    for (const method of ["GET", "POST"]) {
      const proof = nativeIngressProof(request(path, method), now);
      expect(proof).not.toBeNull();
      expect(
        nativeBffProofValid(backend(path.slice(4), proof, method), key, now),
      ).toBe(true);
      expect(
        nativeBffProofValid(
          backend(path.slice(4), proof, method === "GET" ? "POST" : "GET"),
          key,
          now,
        ),
      ).toBe(false);
      for (const alias of [
        path + "/",
        path + "?",
        path.replace("/name", "/Name"),
        path.replace("name", "%6eame"),
        path.replace("/auth/", "/v1/auth/"),
      ]) {
        expect(nativeIngressProof(request(alias, method), now)).toBeNull();
      }
      expect(
        nativeBffProofValid(
          backend(path.slice(4), proof, method, { "x-account-id": "other" }),
          key,
          now,
        ),
      ).toBe(false);
    }
    for (const method of ["PATCH", "PUT", "DELETE", "OPTIONS", "HEAD"])
      expect(nativeIngressProof(request(path, method), now)).toBeNull();
  });

  it("requires the v2 origin claim and binds successful guard context only to that server request", () => {
    const path = "/api/auth/native/capabilities";
    const subject = (
      signature: string | null,
      extra: Record<string, string> = {},
    ) => ({
      ...backend(path.slice(4), signature, "GET", {
        host: "private-binding.fixture.invalid",
        "x-forwarded-host": "private-binding.fixture.invalid",
        ...extra,
      }),
      url: path.slice(4),
    });
    const proof = nativeIngressProof(request(path))!;
    const time = String(Math.floor(now / 1000));
    const altOriginMac = createHmac("sha256", key)
      .update(
        [
          "genyxo-native-bff-v2",
          "https://other.fixture.invalid",
          "GET",
          path,
          time,
        ].join("\n"),
      )
      .digest("base64url");
    const legacyMac = createHmac("sha256", key)
      .update("GET\n" + path + "\n" + time)
      .digest("base64url");
    expect(nativeBffProofValid(subject(time + "." + legacyMac), key, now)).toBe(
      false,
    );
    expect(
      nativeBffProofValid(subject("v2." + time + "." + altOriginMac), key, now),
    ).toBe(false);
    expect(nativeBffProofValid(subject(proof + "\n"), key)).toBe(false);
    expect(
      nativeBffProofValid(
        { ...subject(proof), originalUrl: path.slice(4) + "\n" },
        key,
      ),
    ).toBe(false);
    const req = subject(proof);
    const typed = req as unknown as Parameters<typeof nativeSiteBffRequest>[0];
    expect(nativeBffProofValid(req, key)).toBe(true);
    expect(verifiedNativeBffOrigin(req)).toBeNull();
    expect(nativeSiteBffRequest(typed, origin, "verified-bff")).toBe(false);
    expect(nativeSiteBffRequest(typed, origin)).toBe(false);
    expect(bindVerifiedNativeBffOrigin(req, key)).toBe(true);
    expect(verifiedNativeBffOrigin(req)).toBe(origin);
    expect(verifiedNativeBffOrigin({ ...req })).toBeNull();
    expect(nativeSiteBffRequest(typed, origin, "verified-bff")).toBe(true);
    expect(
      nativeSiteBffRequest(
        typed,
        "https://other.fixture.invalid",
        "verified-bff",
      ),
    ).toBe(false);
    expect(
      bindVerifiedNativeBffOrigin(
        req,
        Buffer.from(key.map((byte) => byte ^ 255)),
      ),
    ).toBe(false);
    expect(verifiedNativeBffOrigin(req)).toBeNull();
    const spoof = subject(null, {
      "x-forwarded-host": "genyxo.com",
      "x-genyxo-public-origin": origin,
    });
    expect(bindVerifiedNativeBffOrigin(spoof, key)).toBe(false);
    expect(verifiedNativeBffOrigin(spoof)).toBeNull();
  });

  it("does not generate proofs for alternate aliases, malformed method or unprovisioned key", () => {
    for (const path of [
      "/auth/native/capabilities",
      "/v1/auth/native/capabilities",
      "/api/auth/native/capabilities?",
      "/api/auth/native/capabilities/?state=ignored",
      "/api/other",
    ]) {
      expect(nativeIngressProof(request(path), now)).toBeNull();
    }
    expect(
      nativeIngressProof(
        request("/api/auth/native/capabilities", "GET", "www.genyxo.com"),
        now,
      ),
    ).toBeNull();
    expect(
      nativeIngressProof(request("/api/auth/native/capabilities", "POST"), now),
    ).toBeNull();
    delete process.env.GENYXO_NATIVE_BFF_KEY;
    expect(
      nativeIngressProof(request("/api/auth/native/capabilities"), now),
    ).toBeNull();
  });

  it("keeps actual App gate off unless separate credentials and isolated or TLS production Redis are explicit", () => {
    const env = {
      GENYXO_REAL_NATIVE_ACCOUNT: "1",
      GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
      FRONTEND_URL: origin,
      NODE_ENV: "production",
      REDIS_URL: "rediss://redis.invalid:6379",
      JWT_SECRET: randomBytes(32).toString("base64url"),
      GENYXO_NATIVE_BFF_KEY: key.toString("base64url"),
      GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL:
        randomBytes(32).toString("base64url"),
    };
    expect(readNativeAccountAppOptions({})).toBeNull();
    expect(readNativeAccountAppOptions(env)).not.toBeNull();
    expect(
      readNativeAccountAppOptions({
        ...env,
        REDIS_URL: "redis://wrong.invalid",
      }),
    ).toBeNull();
    expect(
      readNativeAccountAppOptions({
        ...env,
        GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL:
          env.GENYXO_NATIVE_BFF_KEY,
      }),
    ).toBeNull();
    expect(
      readNativeAccountAppOptions({
        ...env,
        GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "",
      }),
    ).toBeNull();
  });

  it("composes the App DI once with version-neutral exact ingress and refuses to advertise on unhealthy Account stores", async () => {
    const source = {
      isInitialized: true,
      createQueryRunner: jest.fn(() => ({
        connect: () => Promise.resolve(),
        query: () => Promise.resolve([{ ready: 1 }]),
        release: () => Promise.resolve(),
      })),
    };
    const redis = {
      ping: jest.fn().mockResolvedValue("PONG"),
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue("OK"),
      eval: jest.fn().mockResolvedValue(1),
    };
    @Global()
    @Module({
      providers: [
        { provide: DataSource, useValue: source },
        { provide: RedisService, useValue: { getOrThrow: () => redis } },
      ],
      exports: [DataSource, RedisService],
    })
    class SyntheticAccountInfra {}
    const selected = RealNativeAccountModule.registerFromApp({
      GENYXO_REAL_NATIVE_ACCOUNT: "1",
      GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
      FRONTEND_URL: origin,
      NODE_ENV: "production",
      REDIS_URL: "rediss://never-contacted.invalid:6379",
      JWT_SECRET: randomBytes(32).toString("base64url"),
      GENYXO_NATIVE_BFF_KEY: key.toString("base64url"),
      GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL:
        randomBytes(32).toString("base64url"),
    });
    const test = await Test.createTestingModule({
      imports: [SyntheticAccountInfra, selected],
    }).compile();
    const app = test.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    try {
      app.enableVersioning({
        type: VersioningType.URI,
        defaultVersion: [VERSION_NEUTRAL, "1"],
      });
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      const path = "/auth/native/capabilities";
      const signed = nativeIngressProof(request("/api" + path));
      if (!signed) throw new Error("expected synthetic BFF proof");
      const headers = {
        host: "private-binding.fixture.invalid",
        "x-forwarded-host": "private-binding.fixture.invalid",
        "x-genyxo-native-ingress": signed,
        "sec-fetch-mode": "cors",
      };
      const get = (url: string, attrs: Record<string, string> = headers) =>
        app.inject({ method: "GET", url, headers: attrs });
      expect(
        (await get(path, { "x-forwarded-host": "genyxo.com" })).statusCode,
      ).toBe(404);
      expect((await get("/v1" + path)).statusCode).toBe(404);
      expect(redis.ping).not.toHaveBeenCalled();
      const response = await get(path);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ protocol: "genyxo-native-account-v1" });
      expect(
        (
          await get(path, {
            ...headers,
            cookie: "gx_session=invalid-synthetic",
          })
        ).statusCode,
      ).toBe(403);
      expect((await get(path, { ...headers, origin })).statusCode).toBe(403);
      expect((await get(path + "?synthetic=1", headers)).statusCode).toBe(404);
      expect(source.createQueryRunner).toHaveBeenCalledWith("master");
      source.isInitialized = false;
      expect((await get(path)).statusCode).toBe(503);

      const exchange = "/auth/native/exchange";
      const guarded = await app.inject({
        method: "POST",
        url: exchange,
        headers,
        payload: {},
      });
      expect(guarded.statusCode).toBe(404);
      const exchangeProof = nativeIngressProof(
        request("/api" + exchange, "POST"),
      );
      if (!exchangeProof) throw new Error("expected proof for exchange");
      const invalidBody = await app.inject({
        method: "POST",
        url: exchange,
        headers: { ...headers, "x-genyxo-native-ingress": exchangeProof },
        payload: {},
      });
      expect(invalidBody.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });
});
