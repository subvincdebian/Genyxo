import { randomBytes } from "node:crypto";
import type { DynamicModule } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { IsNull } from "typeorm";
import {
  NativeRequestStatusModule,
  type NativeStatusIdentity,
} from "./request-status.module";
import {
  NativeRequestStatus,
  type OwnedRequestReader,
  type RequestScope,
  type SettledChargeReader,
} from "./request-status";
import { WorkspaceRequestReader } from "./workspace-reader";

const key = "synthetic-request-01";
const route = "/chat/workspace/requests/" + key + "/status";
const personal = { kind: "personal", projectId: null } as const;
const organization = { kind: "organization", orgId: "synthetic-org" } as const;
const project = { kind: "project", projectId: 15 } as const;
const unknown = { kind: "unknown" } as const;
const fresh = () => randomBytes(32).toString("base64url");
const tokenA = "gx-lab-native." + fresh();
const tokenB = "gx-lab-native." + fresh();
const headerA = "Bearer " + tokenA;
const headerB = "Bearer " + tokenB;
const row = {
  ownerId: 10,
  requestKey: key,
  scope: personal,
  phase: "complete",
  conversationId: 20,
  messageId: 30,
};

function fixture() {
  const records = {
    find: jest.fn().mockResolvedValue(row),
    canReadConversation: jest.fn().mockResolvedValue(true),
    canReadMessage: jest.fn().mockResolvedValue(true),
  } satisfies OwnedRequestReader;
  const ledger = {
    findFinal: jest.fn().mockResolvedValue(null),
  } satisfies SettledChargeReader;
  const identity = {
    verifyNativeBearer: jest.fn(async (token: string) => {
      const accountId = token === tokenA ? 10 : token === tokenB ? 11 : null;
      return accountId
        ? {
            accountId,
            sessionId: "synthetic-native-" + accountId,
            scope: personal,
          }
        : null;
    }) as jest.Mock<
      ReturnType<NativeStatusIdentity["verifyNativeBearer"]>,
      [string]
    >,
  } satisfies NativeStatusIdentity;
  return { records, ledger, identity };
}

async function start(mod: DynamicModule) {
  const loaded = await Test.createTestingModule({ imports: [mod] }).compile();
  const fastify = new FastifyAdapter();
  // An existing web-shaped request.user is deliberately irrelevant.
  fastify.getInstance().addHook("onRequest", (req, _reply, done) => {
    Object.assign(req, { user: { id: 10 } });
    done();
  });
  const app = loaded.createNestApplication<NestFastifyApplication>(fastify, {
    logger: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

describe("private Account reconciliation GET with explicit native verifier", () => {
  let app: NestFastifyApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it("is absent by default", async () => {
    app = await start(NativeRequestStatusModule.register());
    expect((await app.inject({ method: "GET", url: route })).statusCode).toBe(
      404,
    );
  });

  it("does not consult a web cookie, web JWT, web marker, Gateway key or request.user", async () => {
    const { identity, records, ledger } = fixture();
    app = await start(
      NativeRequestStatusModule.register({
        requestStatus: true,
        identity,
        records,
        ledger,
      }),
    );
    const jwt = new JwtService({ secret: fresh() }).sign({ sub: 10 });
    const samples = [
      {},
      { cookie: "gx_session=" + jwt },
      { authorization: "Bearer " + jwt },
      {
        authorization:
          "Bearer gx-cookie." + Buffer.from("synthetic").toString("base64url"),
      },
      { authorization: "Bearer gx_live_" + fresh() },
      { authorization: headerA, cookie: "gx_session=" + jwt },
      { authorization: headerA, origin: "https://account.example.test" },
      { authorization: headerA, "sec-fetch-mode": "cors" },
    ];
    for (const headers of samples) {
      expect(
        (await app.inject({ method: "GET", url: route, headers })).statusCode,
      ).toBe(401);
    }
    expect(identity.verifyNativeBearer).not.toHaveBeenCalled();
    const opaqueButNotIssued = "gx-lab-native." + fresh();
    expect(
      (
        await app.inject({
          method: "GET",
          url: route,
          headers: { authorization: "Bearer " + opaqueButNotIssued },
        })
      ).statusCode,
    ).toBe(401);
    expect(identity.verifyNativeBearer.mock.calls).toEqual([
      [opaqueButNotIssued],
    ]);
    expect(records.find).not.toHaveBeenCalled();
    expect(ledger.findFinal).not.toHaveBeenCalled();
  });

  it("accepts only a verified native identity and reads without generation/retry/debit", async () => {
    const { identity, records, ledger } = fixture();
    app = await start(
      NativeRequestStatusModule.register({
        requestStatus: true,
        identity,
        records,
        ledger,
      }),
    );
    const get = (url = route) =>
      app!.inject({ method: "GET", url, headers: { authorization: headerA } });
    expect((await get(route + "?userId=11")).statusCode).toBe(400);
    expect((await get(route.replace(key, "short"))).statusCode).toBe(400);
    expect(records.find).not.toHaveBeenCalled();
    const first = await get(),
      second = await get();
    expect(first.statusCode).toBe(200);
    expect(first.headers["cache-control"]).toContain("no-store");
    expect(first.json()).toEqual({
      clientRequestId: key,
      phase: "complete",
      conversationId: 20,
      messageId: 30,
      credits: { state: "unknown" },
    });
    expect(second.json()).toEqual(first.json());
    expect(
      (
        await app.inject({
          method: "POST",
          url: route,
          headers: { authorization: headerA },
        })
      ).statusCode,
    ).toBe(404);
    expect(records.find.mock.calls).toEqual([
      [10, key],
      [10, key],
    ]);
    expect(ledger.findFinal.mock.calls).toEqual([
      [10, key],
      [10, key],
    ]);
  });

  it("hides foreign, unproved, org/project and gone rows with the same 404", async () => {
    const { identity, records, ledger } = fixture();
    app = await start(
      NativeRequestStatusModule.register({
        requestStatus: true,
        identity,
        records,
        ledger,
      }),
    );
    const get = (
      authorization = headerA,
      headers: Record<string, string> = {},
    ) =>
      app!.inject({
        method: "GET",
        url: route,
        headers: { authorization, ...headers },
      });
    records.find.mockResolvedValueOnce(null);
    const missing = await get();
    const responses = [await get(headerB)];
    for (const scope of [
      organization,
      project,
      unknown,
      { ...personal, tenantId: "unexpected" },
      undefined,
    ]) {
      records.find.mockResolvedValueOnce({ ...row, scope });
      responses.push(await get());
    }
    records.canReadConversation.mockResolvedValueOnce(false);
    responses.push(await get());
    for (const scope of [
      organization,
      project,
      unknown,
    ] satisfies RequestScope[]) {
      identity.verifyNativeBearer.mockResolvedValueOnce({
        accountId: 10,
        sessionId: "valid-native",
        scope,
      });
      responses.push(await get());
    }
    responses.push(
      await get(headerA, { "x-org-id": "synthetic" }),
      await get(headerA, { "x-project-id": "5" }),
    );
    for (const response of [missing, ...responses]) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual(missing.json());
    }
    expect(records.find).toHaveBeenCalledTimes(8);
    expect(ledger.findFinal).not.toHaveBeenCalled();
  });

  it("treats verifier and read failures as 503 without side effects, leakage or retry", async () => {
    const { identity, records, ledger } = fixture();
    app = await start(
      NativeRequestStatusModule.register({
        requestStatus: true,
        identity,
        records,
        ledger,
      }),
    );
    const get = () =>
      app!.inject({
        method: "GET",
        url: route,
        headers: { authorization: headerA },
      });
    identity.verifyNativeBearer.mockRejectedValueOnce(
      new Error("synthetic verifier outage"),
    );
    const authFailure = await get();
    expect(records.find).not.toHaveBeenCalled();
    records.find.mockRejectedValueOnce(new Error("synthetic storage outage"));
    const readFailure = await get();
    for (const response of [authFailure, readFailure]) {
      expect(response.statusCode).toBe(503);
      expect(response.payload).not.toContain("synthetic");
    }
    expect(identity.verifyNativeBearer).toHaveBeenCalledTimes(2);
    expect(records.find).toHaveBeenCalledTimes(1);
    expect(ledger.findFinal).not.toHaveBeenCalled();
  });

  it.each(["processing", "failed", "legacy"])(
    "never invents a result/message for %s",
    async (phase) => {
      const { records } = fixture();
      records.find.mockResolvedValue({ ...row, phase, conversationId: null });
      const status = await new NativeRequestStatus(records).read(10, key);
      expect(status).toMatchObject({
        phase: phase === "legacy" ? "unknown" : phase,
        conversationId: null,
        messageId: null,
        credits: { state: "unknown" },
      });
      expect(records.canReadMessage).not.toHaveBeenCalled();
    },
  );

  it("requires exact final personal owner/request entry; confirmed zero differs from unknown", async () => {
    const { records, ledger } = fixture();
    const lookup = new NativeRequestStatus(records, ledger);
    for (const entry of [
      { ownerId: 11, requestKey: key, scope: personal, chargedCredits: "1" },
      {
        ownerId: 10,
        requestKey: key + "-x",
        scope: personal,
        chargedCredits: "1",
      },
      {
        ownerId: 10,
        requestKey: key,
        scope: organization,
        chargedCredits: "1",
      },
      { ownerId: 10, requestKey: key, scope: personal, chargedCredits: "-1" },
    ]) {
      ledger.findFinal.mockResolvedValueOnce(entry);
      expect((await lookup.read(10, key))?.credits).toEqual({
        state: "unknown",
      });
    }
    for (const chargedCredits of ["0", "1.2500"]) {
      ledger.findFinal.mockResolvedValueOnce({
        ownerId: 10,
        requestKey: key,
        scope: personal,
        chargedCredits,
      });
      expect((await lookup.read(10, key))?.credits).toEqual({
        state: "known",
        chargedCredits,
        source: "settled_request_ledger",
      });
    }
    records.canReadMessage.mockResolvedValueOnce(false);
    expect((await lookup.read(10, key))?.messageId).toBeNull();
  });

  it("requires provenance to project legacy rows and refuses conversations now in projects", async () => {
    const record = {
      id: 333,
      userId: 10,
      recordKey: key,
      data: {
        status: "complete",
        scope: personal,
        hash: "not-public",
        result: {
          botReply: "private answer",
          conversationId: 20,
          messageId: 30,
          creditsLeft: 81,
        },
      },
    };
    const findOne = jest.fn().mockResolvedValue(record);
    const conversations = { existsBy: jest.fn().mockResolvedValue(true) };
    const messages = { existsBy: jest.fn().mockResolvedValue(true) };
    const bare = new NativeRequestStatus(
      new WorkspaceRequestReader({ findOne }, conversations, messages),
    );
    expect(await bare.read(10, key)).toBeNull();
    const proof = {
      find: jest.fn().mockResolvedValue({
        ownerId: 10,
        requestKey: key,
        scope: personal,
        recordId: 333,
      }),
    };
    const scoped = new NativeRequestStatus(
      new WorkspaceRequestReader({ findOne }, conversations, messages, proof),
    );
    for (const invalid of [
      { ownerId: 11, requestKey: key, scope: personal },
      { ownerId: 10, requestKey: key + "-x", scope: personal },
      { ownerId: 10, requestKey: key, scope: unknown },
    ]) {
      proof.find.mockResolvedValueOnce(invalid);
      expect(await scoped.read(10, key)).toBeNull();
    }
    expect(findOne).not.toHaveBeenCalled();
    proof.find.mockResolvedValueOnce({
      ownerId: 10,
      requestKey: key,
      scope: personal,
      recordId: 334,
    });
    expect(await scoped.read(10, key)).toBeNull();
    expect(await scoped.read(10, key)).toEqual({
      clientRequestId: key,
      phase: "complete",
      conversationId: 20,
      messageId: 30,
      credits: { state: "unknown" },
    });
    expect(findOne).toHaveBeenCalledWith({
      where: { userId: 10, kind: "request", recordKey: key },
      select: { id: true, userId: true, recordKey: true, data: true },
    });
    expect(conversations.existsBy).toHaveBeenCalledWith({
      userId: 10,
      id: 20,
      projectId: IsNull(),
    });
    expect(messages.existsBy).toHaveBeenCalledWith({
      userId: 10,
      conversationId: 20,
      id: 30,
      sender: "bot",
    });
    conversations.existsBy.mockResolvedValueOnce(false);
    expect(await scoped.read(10, key)).toBeNull();
  });
});
