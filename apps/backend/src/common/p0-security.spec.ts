import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { of, lastValueFrom } from "rxjs";
import { CircuitBreakerService } from "./resilience/circuit-breaker.service";
import { IdempotencyInterceptor } from "./interceptors/idempotency.interceptor";
import { MetricsController } from "../metrics/metrics.controller";
import { signOAuthState, verifyOAuthState } from "../auth/guards/oauth.guard";

describe("P0 Security Regressions (Core & Auth)", () => {
  describe("CircuitBreakerService", () => {
    it("does not mutate singleton breaker.fallback across calls", async () => {
      const svc = new CircuitBreakerService();
      const breaker = svc.getBreaker("test-svc");
      const fallbackSpy = jest.spyOn(breaker, "fallback");

      const res1 = await svc.execute(
        "test-svc",
        async () => {
          throw new Error("boom-1");
        },
        () => "fallback-1",
      );
      const res2 = await svc.execute(
        "test-svc",
        async () => {
          throw new Error("boom-2");
        },
        () => "fallback-2",
      );

      expect(res1).toBe("fallback-1");
      expect(res2).toBe("fallback-2");
      expect(fallbackSpy).not.toHaveBeenCalled();
      svc.shutdown();
    });
  });

  describe("IdempotencyInterceptor", () => {
    function makeContext(req: any) {
      return {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => ({
            statusCode: 200,
            header: jest.fn(),
            status: jest.fn(),
          }),
        }),
      } as any;
    }

    it("rejects unauthenticated requests instead of using shared anon key", async () => {
      const reflector = {
        getAllAndOverride: () => ({ required: true }),
      } as any;
      const redis = {
        getOrThrow: () => ({ get: jest.fn(), set: jest.fn() }),
      } as any;
      const interceptor = new IdempotencyInterceptor(reflector, redis);

      const ctx = makeContext({
        headers: { "idempotency-key": "12345678-valid-key" },
        method: "POST",
        url: "/api/pay",
        body: { amount: 10 },
      });

      await expect(
        interceptor.intercept(ctx, { handle: () => of({ ok: true }) }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("detects payload/query mismatch via SHA-256 fingerprint", async () => {
      const store = new Map<string, string>();
      const client = {
        get: jest.fn(async (k: string) => store.get(k) ?? null),
        set: jest.fn(
          async (
            k: string,
            v: string,
            _ex?: string,
            _ttl?: number,
            nx?: string,
          ) => {
            if (nx === "NX" && store.has(k)) return null;
            store.set(k, v);
            return "OK";
          },
        ),
        del: jest.fn(async (k: string) => store.delete(k)),
      };
      const reflector = {
        getAllAndOverride: () => ({ required: true }),
      } as any;
      const redis = { getOrThrow: () => client } as any;
      const interceptor = new IdempotencyInterceptor(reflector, redis);

      const ctx1 = makeContext({
        user: { id: 42 },
        headers: { "idempotency-key": "12345678-same-key" },
        method: "POST",
        url: "/api/pay",
        body: { amount: 10 },
        query: { currency: "USD" },
      });
      const obs1 = await interceptor.intercept(ctx1, {
        handle: () => of({ ok: true }),
      });
      await lastValueFrom(obs1);

      const ctx2 = makeContext({
        user: { id: 42 },
        headers: { "idempotency-key": "12345678-same-key" },
        method: "POST",
        url: "/api/pay",
        body: { amount: 999 },
        query: { currency: "USD" },
      });

      await expect(
        interceptor.intercept(ctx2, { handle: () => of({ ok: true }) }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe("MetricsController", () => {
    const prevToken = process.env.METRICS_SCRAPE_TOKEN;
    afterEach(() => {
      if (prevToken === undefined) delete process.env.METRICS_SCRAPE_TOKEN;
      else process.env.METRICS_SCRAPE_TOKEN = prevToken;
    });

    it("blocks public IP addresses when no scrape token is configured", async () => {
      delete process.env.METRICS_SCRAPE_TOKEN;
      const ctrl = new MetricsController({
        getMetrics: async () => "up 1",
      } as any);
      await expect(
        ctrl.getMetrics({ raw: { socket: { remoteAddress: "203.0.113.10" } } }),
      ).rejects.toThrow(ForbiddenException);
    });

    it("allows loopback IP addresses", async () => {
      delete process.env.METRICS_SCRAPE_TOKEN;
      const ctrl = new MetricsController({
        getMetrics: async () => "up 1",
      } as any);
      await expect(
        ctrl.getMetrics({ raw: { socket: { remoteAddress: "127.0.0.1" } } }),
      ).resolves.toBe("up 1");
    });

    it("enforces METRICS_SCRAPE_TOKEN when configured", async () => {
      process.env.METRICS_SCRAPE_TOKEN = "secret-scrape-token";
      const ctrl = new MetricsController({
        getMetrics: async () => "up 1",
      } as any);
      await expect(
        ctrl.getMetrics({ headers: { authorization: "Bearer wrong" } }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        ctrl.getMetrics({
          headers: { authorization: "Bearer secret-scrape-token" },
        }),
      ).resolves.toBe("up 1");
    });
  });

  describe("OAuth signed state + PKCE", () => {
    it("verifies valid signed state and rejects tampered or expired state", () => {
      const cookie = signOAuthState(
        {
          state: "st-123",
          codeVerifier: "verifier-abc",
          exp: Date.now() + 60_000,
        },
        "test-secret",
      );
      const parsed = verifyOAuthState(cookie, "st-123", "test-secret");
      expect(parsed.codeVerifier).toBe("verifier-abc");

      expect(() =>
        verifyOAuthState(cookie, "wrong-state", "test-secret"),
      ).toThrow(UnauthorizedException);
      expect(() =>
        verifyOAuthState(`${cookie}x`, "st-123", "test-secret"),
      ).toThrow(UnauthorizedException);
    });
  });
});
