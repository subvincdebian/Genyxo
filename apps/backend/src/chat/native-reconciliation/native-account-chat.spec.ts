import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { Conversation } from "../conversation.entity";
import {
  MAX_NATIVE_RECENT,
  type NativeConversationScopeReader,
} from "./native-recent-conversations";
import { PricingService } from "../pricing.service";
import {
  NativeTextAdmission,
  type NativeTextAdmissionProof,
  type NativeTextAuthority,
} from "./native-text-admission";
import {
  NativeAccountChatModule,
  type NativeAccountModelIdentity,
} from "./native-account-chat.module";
import {
  nativeModelCatalog,
  validateNativeTextProposal,
} from "./native-model-catalog";

jest.mock(
  "@/shared/config/site",
  () => jest.requireActual("../../../../web/src/fsd/shared/config/site"),
  { virtual: true },
);
jest.mock(
  "@/shared/server/backend-proxy",
  () =>
    jest.requireActual("../../../../web/src/fsd/shared/server/backend-proxy"),
  { virtual: true },
);
const webRoute = jest.requireActual<{
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
}>("../../../../web/app/api/[[...path]]/route");

const IDENTITY = Symbol("fixtureProductNativeIdentity");
const SCOPE = Symbol("fixtureProductScope");
const SOURCE = Symbol("fixtureAccountPrimary");
const TEXT = Symbol("fixtureNativeTextAuthority");
const token = "gx-native." + randomBytes(32).toString("base64url");
const sameSuffixLab = token.replace("gx-native.", "gx-lab-native.");
const pricing = new PricingService();
const anonymousPath = "/api/chat/native/models";
const site = "http://127.0.0.1:43121";

async function harness(
  identity?: NativeAccountModelIdentity,
  recent?: {
    scope: NativeConversationScopeReader;
    source: object;
  },
  authority?: NativeTextAuthority,
) {
  @Module({
    providers: [
      { provide: IDENTITY, useValue: identity },
      ...(authority ? [{ provide: TEXT, useValue: authority }] : []),
      ...(recent
        ? [
            { provide: SCOPE, useValue: recent.scope },
            { provide: SOURCE, useValue: recent.source },
          ]
        : []),
    ],
    exports: [
      IDENTITY,
      ...(recent ? [SCOPE, SOURCE] : []),
      ...(authority ? [TEXT] : []),
    ],
  })
  class FixtureAccount {}
  const context = await Test.createTestingModule({
    imports: [
      identity
        ? NativeAccountChatModule.register({
            nativeModelCatalog: true,
            imports: [FixtureAccount],
            identityToken: IDENTITY,
            ...(authority ? { textAdmission: { authorityToken: TEXT } } : {}),
            ...(recent
              ? {
                  recent: {
                    personalScopeToken: SCOPE,
                    accountDataSourceToken: SOURCE,
                  },
                }
              : {}),
          })
        : NativeAccountChatModule.register(),
    ],
  }).compile();
  const app = context.createNestApplication(
    new FastifyAdapter({ logger: false, forceCloseConnections: true }),
    { logger: false },
  );
  const fetchModes: (string | undefined)[] = [];
  app
    .getHttpAdapter()
    .getInstance()
    .addHook("onRequest", (req, _reply, next) => {
      fetchModes.push(req.headers["sec-fetch-mode"]);
      next();
    });
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address() as AddressInfo;
  expect(address.address).toBe("127.0.0.1");
  const prior = process.env.BACKEND_URL;
  process.env.BACKEND_URL = `http://127.0.0.1:${address.port}`;
  function viaProxy(
    path = anonymousPath,
    credential = token,
    headers: Record<string, string> = {},
    method: "GET" | "POST" = "GET",
  ) {
    return webRoute[method](
      new Request(site + path, {
        method,
        headers: {
          ...(credential ? { Authorization: "Bearer " + credential } : {}),
          ...headers,
        },
        signal: AbortSignal.timeout(4000),
      }),
    );
  }
  return {
    context,
    fetchModes,
    viaProxy,
    async close() {
      if (prior === undefined) delete process.env.BACKEND_URL;
      else process.env.BACKEND_URL = prior;
      await app.close();
    },
  };
}

describe("native Account read-only model catalogue", () => {
  it("uses the actual web route and real Fastify transport with the trusted product verifier", async () => {
    const calls = jest.fn(async (arg: string) =>
      arg === token ? { accountId: 77, sessionId: "known-native" } : null,
    );
    const h = await harness({ fromNativeBearer: calls });
    try {
      const response = await h.viaProxy();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const catalog = await response.json();
      expect(catalog).toEqual(nativeModelCatalog(pricing));
      expect(catalog.capabilities).toEqual({ stream: false, stop: false });
      expect(catalog.models).toEqual(
        expect.arrayContaining([
          {
            id: "google/gemini-3.5-flash-lite",
            label: "Gemini 3.5 Flash-Lite",
            creditCost: pricing.getModelConfig("google/gemini-3.5-flash-lite")!
              .cost,
            reasoningLevels: [],
          },
          {
            id: "openai/gpt-6.2-astra",
            label: "GPT-6.2 Astra",
            creditCost: pricing.getModelConfig("openai/gpt-6.2-astra")!.cost,
            reasoningLevels: [],
          },
        ]),
      );
      for (const model of catalog.models) {
        expect(model.creditCost).toBe(pricing.getModelConfig(model.id)?.cost);
        expect(model.reasoningLevels).toEqual([]);
      }
      expect(catalog.models.map((m: { id: string }) => m.id)).not.toEqual(
        expect.arrayContaining([
          "openai/dall-e-3",
          "google/gemini-embedding-2",
        ]),
      );
      // No explicit Sec-Fetch-Mode from the native caller above: actual web
      // proxy fetch added cors to the outgoing HTTP request.
      expect(h.fetchModes).toEqual(["cors"]);
      expect(calls).toHaveBeenCalledTimes(1);
      expect(calls).toHaveBeenCalledWith(token);
    } finally {
      await h.close();
    }
  });

  it("refuses browser, lab, scope, replay and invalid sessions before reading an Account catalogue", async () => {
    const fromNativeBearer = jest.fn<
      Promise<{ accountId: number; sessionId: string } | null>,
      [string]
    >();
    fromNativeBearer.mockResolvedValue(null);
    const h = await harness({ fromNativeBearer });
    try {
      const denied = [
        [await h.viaProxy(anonymousPath, ""), 401],
        [await h.viaProxy(anonymousPath, "web.session.jwt"), 401],
        [await h.viaProxy(anonymousPath, sameSuffixLab), 401],
        [
          await h.viaProxy(anonymousPath, token, { cookie: "gx_session=web" }),
          401,
        ],
        [await h.viaProxy(anonymousPath, token, { origin: site }), 401],
        [
          await h.viaProxy(anonymousPath, token, {
            "sec-fetch-site": "same-origin",
            "sec-fetch-dest": "empty",
          }),
          401,
        ],
        [
          await h.viaProxy(anonymousPath, token, { "x-tenant-id": "other" }),
          403,
        ],
        [await h.viaProxy(anonymousPath + "?accountId=12"), 400],
      ] as const;
      for (const [res, status] of denied) {
        expect(res.status).toBe(status);
        expect((await res.json()).models).toBeUndefined();
      }
      expect(fromNativeBearer).not.toHaveBeenCalled();
      const revoked = await h.viaProxy();
      expect(revoked.status).toBe(401);
      await revoked.text();
      fromNativeBearer.mockResolvedValueOnce({
        accountId: 0,
        sessionId: "not-an-account",
      });
      const malformed = await h.viaProxy();
      expect(malformed.status).toBe(401);
      await malformed.text();
      fromNativeBearer.mockRejectedValueOnce(
        new Error("private store details"),
      );
      const unavailable = await h.viaProxy();
      expect(unavailable.status).toBe(503);
      expect(await unavailable.text()).not.toContain("private store details");
    } finally {
      await h.close();
    }
  });

  it("has no route when disabled and adds no native start, stream or stop route when enabled", async () => {
    const disabled = await harness();
    try {
      const response = await disabled.viaProxy();
      expect(response.status).toBe(404);
      await response.text();
    } finally {
      await disabled.close();
    }
    const enabled = await harness({
      fromNativeBearer: async () => ({
        accountId: 77,
        sessionId: "known-native",
      }),
    });
    try {
      for (const action of ["conversations", "stream", "stop"]) {
        const response = await enabled.viaProxy(
          "/api/chat/native/" + action,
          token,
          {},
          "POST",
        );
        expect(response.status).toBe(404);
        await response.text();
      }
    } finally {
      await enabled.close();
    }
  });

  it("validates only strict text proposals with the existing Account DTO; no provider or pricing override", () => {
    const request = {
      message: "<b>hello</b>",
      model: "google/gemini-3.5-flash-lite",
      clientRequestId: "proposal-01",
      conversationId: 9,
    };
    expect(validateNativeTextProposal(request, pricing)).toEqual({
      ...request,
      message: "hello",
    });
    for (const patch of [
      { projectId: 44 },
      { clientRequestId: "proposal-01\n" },
      { model: "auto" },
      { model: "openai/dall-e-3" },
      { reasoningLevel: "high" },
      { mode: "agent" },
      { creditCost: 0 },
      { files: [] },
      { fallbackModels: ["openrouter/free"] },
      { accountId: 1 },
      { conversationId: "9" },
      { message: "x".repeat(2001) },
      { message: "<b></b>" },
    ]) {
      expect(() =>
        validateNativeTextProposal({ ...request, ...patch }, pricing),
      ).toThrow();
    }
  });
});

const recentPath = "/api/chat/native/conversations";
const owner = { accountId: 77, sessionId: "known-native" };
const verifiedAccount = {
  fromNativeBearer: async (credential: string) =>
    credential === token ? owner : null,
};
const personal = { ...owner, scope: { kind: "personal", projectId: null } };
function conversation(index: number) {
  return {
    id: 500 - index,
    publicId: "f035fffa-4688-4dae-8679-" + String(index + 1).padStart(12, "0"),
    title:
      index === 0
        ? "Only plain\u202E title " + "x".repeat(130)
        : "Personal " + index,
    userId: owner.accountId,
    projectId: null,
    archivedAt: null,
    lastActivityAt: new Date(Date.UTC(2026, 11, 22, 10) - index * 60_000),
    contextSummary: "never serialize summary",
    messages: [{ content: "never serialize body" }],
  };
}
function recentDependencies(
  rows: object[],
  scopeProof: Awaited<
    ReturnType<NativeConversationScopeReader["readEffectiveScope"]>
  > = personal,
) {
  const scope = {
    readEffectiveScope: jest
      .fn<
        ReturnType<NativeConversationScopeReader["readEffectiveScope"]>,
        Parameters<NativeConversationScopeReader["readEffectiveScope"]>
      >()
      .mockResolvedValue(scopeProof),
  };
  const find = jest.fn(async () => rows);
  const save = jest.fn();
  const update = jest.fn();
  const getRepository = jest.fn(() => ({ find, save, update }));
  const connect = jest.fn();
  const release = jest.fn();
  const source = {
    createQueryRunner: jest.fn(() => ({
      connect,
      release,
      manager: { getRepository },
    })),
  };
  return { scope, source, getRepository, find, save, update, connect, release };
}

describe("native Account recent personal conversation summaries", () => {
  it("is opt-in separately: catalogue alone exposes no recent summaries or mutations", async () => {
    const h = await harness(verifiedAccount);
    try {
      const recent = await h.viaProxy(recentPath);
      expect(recent.status).toBe(404);
      await recent.text();
      const catalog = await h.viaProxy();
      expect((await catalog.json()).capabilities).toEqual({
        stream: false,
        stop: false,
      });
    } finally {
      await h.close();
    }
  });

  it("uses exact current personal scope and bounded primary-side read of canonical Conversation summaries", async () => {
    const rows = Array.from({ length: MAX_NATIVE_RECENT + 1 }, (_, i) =>
      conversation(i),
    );
    const d = recentDependencies(rows);
    const h = await harness(verifiedAccount, d);
    try {
      const response = await h.viaProxy(recentPath);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const page = await response.json();
      expect(Object.keys(page).sort()).toEqual([
        "conversations",
        "hasMore",
        "version",
      ]);
      expect(page.version).toBe(1);
      expect(page.hasMore).toBe(true);
      expect(page.conversations).toHaveLength(MAX_NATIVE_RECENT);
      expect(Object.keys(page.conversations[0]).sort()).toEqual([
        "lastActivityAt",
        "publicId",
        "title",
      ]);
      expect(page.conversations[0]).toEqual({
        publicId: rows[0].publicId,
        title:
          "Only plain  title " + "x".repeat(120 - "Only plain  title ".length),
        lastActivityAt: rows[0].lastActivityAt.toISOString(),
      });
      expect(page.conversations[MAX_NATIVE_RECENT - 1].publicId).toBe(
        rows[MAX_NATIVE_RECENT - 1].publicId,
      );
      expect(JSON.stringify(page)).not.toContain("never serialize");
      expect(d.scope.readEffectiveScope.mock.calls).toEqual([[owner], [owner]]);
      expect(d.source.createQueryRunner).toHaveBeenCalledWith("master");
      expect(d.getRepository).toHaveBeenCalledWith(Conversation);
      expect(d.find).toHaveBeenCalledWith({
        where: {
          userId: owner.accountId,
          projectId: expect.objectContaining({ type: "isNull" }),
          archivedAt: expect.objectContaining({ type: "isNull" }),
          publicId: expect.objectContaining({
            type: "not",
            child: expect.objectContaining({ type: "isNull" }),
          }),
        },
        select: {
          id: true,
          publicId: true,
          title: true,
          userId: true,
          projectId: true,
          archivedAt: true,
          lastActivityAt: true,
        },
        order: { lastActivityAt: "DESC", id: "DESC" },
        take: MAX_NATIVE_RECENT + 1,
      });
      expect(d.connect).toHaveBeenCalledTimes(1);
      expect(d.release).toHaveBeenCalledTimes(1);
      expect(d.save).not.toHaveBeenCalled();
      expect(d.update).not.toHaveBeenCalled();
    } finally {
      await h.close();
    }
  });

  it("rejects spoofed account/scope and missing, project, ambiguous or changed server scope", async () => {
    const d = recentDependencies([conversation(0)]);
    const h = await harness(verifiedAccount, d);
    try {
      for (const [path, credential, headers, status] of [
        [recentPath, sameSuffixLab, {}, 401],
        [recentPath, token, { "x-account-id": "999" }, 403],
        [recentPath, token, { "x-tenant-id": "other" }, 403],
        [recentPath + "?projectId=77", token, {}, 400],
      ] as const) {
        const response = await h.viaProxy(path, credential, headers);
        expect(response.status).toBe(status);
        expect((await response.json()).conversations).toBeUndefined();
      }
      expect(d.scope.readEffectiveScope).not.toHaveBeenCalled();
      const proofs = [
        null,
        { ...personal, accountId: 88 },
        { ...personal, sessionId: "replaced" },
        { ...personal, scope: { kind: "organization", orgId: "org" } },
        { ...personal, scope: { kind: "project", projectId: 91 } },
        {
          ...personal,
          scope: { kind: "personal", projectId: null, orgId: "ambiguous" },
        },
      ];
      for (const proof of proofs) {
        d.scope.readEffectiveScope.mockResolvedValueOnce(proof);
        const response = await h.viaProxy(recentPath);
        expect(response.status).toBe(403);
        expect((await response.json()).conversations).toBeUndefined();
      }
      expect(d.source.createQueryRunner).not.toHaveBeenCalled();
      d.scope.readEffectiveScope
        .mockResolvedValueOnce(personal)
        .mockResolvedValueOnce(null);
      const moved = await h.viaProxy(recentPath);
      expect(moved.status).toBe(403);
      expect((await moved.json()).conversations).toBeUndefined();
      expect(d.release).toHaveBeenCalledTimes(1);
    } finally {
      await h.close();
    }
  });

  it("does not serialize any record if the repository returns a foreign, projected, archived, or unkeyed row", async () => {
    const d = recentDependencies([]);
    const h = await harness(verifiedAccount, d);
    try {
      for (const patch of [
        { userId: 88 },
        { projectId: 9 },
        { archivedAt: new Date() },
        { publicId: null },
      ]) {
        d.find.mockResolvedValueOnce([
          conversation(0),
          { ...conversation(1), ...patch, title: "must not disclose" },
        ]);
        const rejected = await h.viaProxy(recentPath);
        expect(rejected.status).toBe(503);
        const raw = await rejected.text();
        expect(raw).not.toContain("must not disclose");
        expect(raw).not.toContain("Only plain");
      }
      expect(d.release).toHaveBeenCalledTimes(4);
      expect(d.save).not.toHaveBeenCalled();
    } finally {
      await h.close();
    }
  });
});

describe("server-only native Account text admission", () => {
  const model = "google/gemini-3.5-flash-lite";
  const body = {
    message: "<b>fixture text</b>",
    model,
    clientRequestId: "native-request-01",
    maxCreditCost: 0,
  };
  const base = (): NativeTextAdmissionProof => ({
    ...owner,
    scope: { kind: "personal", projectId: null },
    model,
    clientRequestId: body.clientRequestId,
    message: "fixture text",
    expiresAt: Date.now() + 1000,
    controls: "strict-zero-credit-new-text-v1",
  });

  it("does not register the internal admission by default, or expose stream/Stop with a proof provider", async () => {
    const before = await harness(verifiedAccount);
    try {
      expect(() => before.context.get(NativeTextAdmission)).toThrow();
    } finally {
      await before.close();
    }

    const prove = jest.fn(async () => base());
    const enabled = await harness(verifiedAccount, undefined, { prove });
    try {
      const catalogue = await enabled.viaProxy();
      expect((await catalogue.json()).capabilities).toEqual({
        stream: false,
        stop: false,
      });
      for (const action of ["stream", "stop"]) {
        const response = await enabled.viaProxy(
          "/api/chat/native/" + action,
          token,
          {},
          "POST",
        );
        expect(response.status).toBe(404);
        await response.text();
      }
      expect(prove).not.toHaveBeenCalled();
      const prepared = await enabled.context
        .get(NativeTextAdmission)
        .prepare(owner, body);
      expect(prepared).toMatchObject({
        state: "prepared",
        principal: owner,
        controls: "strict-zero-credit-new-text-v1",
        intent: { ...body, message: "fixture text" },
      });
      expect(prove).toHaveBeenCalledWith(owner, {
        ...body,
        message: "fixture text",
      });
    } finally {
      await enabled.close();
    }
  });

  it("rejects unauthorized shape, paid quote, absent/out-of-scope/stale proof, changed payload and validator failures", async () => {
    const prove = jest.fn(
      async () => base() as NativeTextAdmissionProof | null,
    );
    const gate = new NativeTextAdmission(pricing, { prove });
    for (const patch of [
      { maxCreditCost: 1 },
      { maxCreditCost: "0" },
      { clientRequestId: "native-request-01\n" },
      { conversationId: 71 },
      { source: "project" },
      { files: [] },
      { mode: "agent" },
      { model: "auto" },
      { message: "<b></b>" },
      { message: "x".repeat(2001) },
    ]) {
      expect(await gate.prepare(owner, { ...body, ...patch })).toEqual({
        state: "denied",
        reason: "invalid",
      });
    }
    expect(
      await gate.prepare(owner, { ...body, model: "openai/gpt-6.2-astra" }),
    ).toEqual({ state: "denied", reason: "price" });
    expect(prove).not.toHaveBeenCalled();
    for (const proof of [
      null,
      { ...base(), accountId: 88 },
      { ...base(), sessionId: "stale-native" },
      { ...base(), scope: { kind: "organization", orgId: "other" } },
      {
        ...base(),
        scope: { kind: "personal", projectId: null, orgId: "ambiguous" },
      },
      { ...base(), model: "different-model" },
      { ...base(), clientRequestId: "different-request" },
      { ...base(), message: "different text" },
      { ...base(), expiresAt: Date.now() - 1000 },
      { ...base(), expiresAt: Date.now() + 10_000 },
    ]) {
      prove.mockResolvedValueOnce(proof);
      expect(await gate.prepare(owner, body)).toEqual({
        state: "denied",
        reason: "policy",
      });
    }
  });

  it("rechecks the canonical price after the asynchronous proof and never prepares an unknown charge", async () => {
    const live = new PricingService();
    const free = live.getModelConfig(model)!;
    const paid = live.getModelConfig("openai/gpt-6.2-astra")!;
    const quote = jest
      .spyOn(live, "getModelConfig")
      .mockReturnValueOnce(free)
      .mockReturnValueOnce(free)
      .mockReturnValueOnce(paid);
    const gate = new NativeTextAdmission(live, { prove: async () => base() });
    expect(await gate.prepare(owner, body)).toEqual({
      state: "denied",
      reason: "price",
    });
    expect(quote).toHaveBeenCalledTimes(3);
  });
});
