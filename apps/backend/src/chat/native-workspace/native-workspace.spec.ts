import { randomBytes } from "node:crypto";
import type { ExecutionContext } from "@nestjs/common";
import type Redis from "ioredis";
import { nativeIngressProof } from "../../../../web/src/fsd/shared/server/native-ingress-proof";
import {
  WORKSPACE_GRANT,
  PROFILE_GRANT,
  type CodeStore,
} from "../../auth/native-desktop/native-login";
import {
  NATIVE_ACCOUNT_TTL_SECONDS,
  NATIVE_WORKSPACE_TTL_SECONDS,
  RealNativeAccountSessions,
} from "../../auth/native-desktop/real-native-account-sessions";
import { RealNativeRedisState } from "../../auth/native-desktop/real-native-redis";
import { nativeConsentPage } from "../../auth/native-desktop/native-workspace-consent";
import type { IntegrationsService } from "../../integrations/integrations.service";
import type { ChatController } from "../chat.controller";
import { PricingService } from "../pricing.service";
import type { VoiceController } from "../voice/voice.controller";
import type { WorkspaceController } from "../workspace/workspace.controller";
import { NativeWorkspaceOperations } from "./native-workspace-operations";
import { NATIVE_WORKSPACE_OPERATIONS } from "./native-workspace-routes";
import { NativeWorkspaceGuard } from "./native-workspace.module";

const origin = "https://genyxo.com";
const parent = { accountId: 41, sessionId: "a".repeat(64) };
const uuid = "11111111-2222-4333-8444-555555555555";

class MemoryStore implements CodeStore {
  readonly rows = new Map<string, string>();
  async create(key: string, value: string) {
    if (this.rows.has(key)) return false;
    this.rows.set(key, value);
    return true;
  }
  async readLive(key: string) {
    return this.rows.get(key) ?? null;
  }
  async deleteIfLiveAndEqual(key: string, expected: string) {
    return this.rows.get(key) === expected && this.rows.delete(key);
  }
}

function sessions(
  workspace: boolean,
  active = () => true,
  version: () => number | null = () => 1,
) {
  const now = Date.now();
  return new RealNativeAccountSessions(
    { verifyAsync: jest.fn() },
    {
      findActive: async () =>
        active()
          ? {
              ...parent,
              sessionVersion: 1,
              expiresAtMs: now + 30 * 24 * 60 * 60 * 1000,
            }
          : null,
      findVersion: async () => version(),
    },
    new MemoryStore(),
    origin,
    () => now,
    false,
    workspace,
  );
}

function context(
  token: string,
  operation: string,
  key: string,
  extra: Record<string, string> = {},
) {
  process.env.GENYXO_NATIVE_BFF_KEY = key;
  const path = "/auth/native/workspace/" + operation;
  const proof = nativeIngressProof(
    new Request(origin + "/api" + path, {
      method: "POST",
      headers: { host: "genyxo.com" },
    }),
  );
  const req = {
    method: "POST",
    originalUrl: path,
    headers: {
      "x-forwarded-host": "private-binding.fixture.invalid",
      "x-genyxo-native-ingress": proof ?? "unsigned",
      authorization: "Bearer " + token,
      ...extra,
    },
  } as Record<string, unknown>;
  return {
    req,
    value: {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({ headers: jest.fn() }),
      }),
    } as unknown as ExecutionContext,
  };
}

describe("native workspace access", () => {
  const key = randomBytes(32).toString("base64url");
  const previous = process.env.GENYXO_NATIVE_BFF_KEY;
  afterAll(() => {
    if (previous === undefined) delete process.env.GENYXO_NATIVE_BFF_KEY;
    else process.env.GENYXO_NATIVE_BFF_KEY = previous;
  });

  it("issues the long session only for an enabled workspace consent", async () => {
    expect(
      await sessions(false).issueForActiveBrowserSession(
        parent,
        WORKSPACE_GRANT,
      ),
    ).toBeNull();
    const enabled = sessions(true);
    expect(
      (await enabled.issueForActiveBrowserSession(parent, WORKSPACE_GRANT))
        ?.expiresInSeconds,
    ).toBe(NATIVE_WORKSPACE_TTL_SECONDS);
    expect(
      (await enabled.issueForActiveBrowserSession(parent, PROFILE_GRANT))
        ?.expiresInSeconds,
    ).toBe(NATIVE_ACCOUNT_TTL_SECONDS);
  });

  it("stores month-long sessions while attempts and grants stay short", async () => {
    const redis = { set: jest.fn().mockResolvedValue("OK") };
    const state = new RealNativeRedisState(redis as unknown as Redis);
    const digest = "a".repeat(64);
    const month = NATIVE_WORKSPACE_TTL_SECONDS * 1000;
    await expect(
      state.store("session").create(digest, "x", month),
    ).resolves.toBe(true);
    await expect(
      state.store("session").create(digest, "x", month + 1),
    ).rejects.toThrow();
    for (const scope of ["attempt", "grant"] as const)
      await expect(
        state.store(scope).create(digest, "x", 900_001),
      ).rejects.toThrow();
  });

  it("admits a workspace session and binds its own account", async () => {
    const store = sessions(true);
    const issued = await store.issueForActiveBrowserSession(
      parent,
      WORKSPACE_GRANT,
    );
    const guard = new NativeWorkspaceGuard(
      Buffer.from(key, "base64url"),
      store,
    );
    const { req, value } = context(issued!.accessToken, "models-list", key);
    await expect(guard.canActivate(value)).resolves.toBe(true);
    expect(req.nativeAccountId).toBe(41);
  });

  it("keeps access after website sign-out and closes it on an account version change", async () => {
    let live = true;
    let version: number | null = 1;
    const store = sessions(
      true,
      () => live,
      () => version,
    );
    const guard = new NativeWorkspaceGuard(
      Buffer.from(key, "base64url"),
      store,
    );
    const profile = await store.issueForActiveBrowserSession(
      parent,
      PROFILE_GRANT,
    );
    const full = await store.issueForActiveBrowserSession(
      parent,
      WORKSPACE_GRANT,
    );
    const status = (token: string, extra?: Record<string, string>) =>
      guard.canActivate(context(token, "projects-list", key, extra).value).then(
        () => 200,
        (error: { getStatus(): number }) => error.getStatus(),
      );
    expect(await status(profile!.accessToken)).toBe(403);
    expect(await status(full!.accessToken, { "x-org-id": "7" })).toBe(404);
    expect(
      await status(full!.accessToken, { "x-genyxo-native-ingress": "0.x" }),
    ).toBe(404);
    expect(await status(full!.accessToken, { origin })).toBe(401);
    live = false;
    expect(await status(full!.accessToken)).toBe(200);
    expect(await status(profile!.accessToken)).toBe(401);
    version = 2;
    expect(await status(full!.accessToken)).toBe(401);
    version = null;
    expect(await status(full!.accessToken)).toBe(401);
  });

  it("signs every published operation", () => {
    for (const operation of [...NATIVE_WORKSPACE_OPERATIONS, "stream"])
      expect(context("x", operation, key).req.headers).not.toHaveProperty(
        "x-genyxo-native-ingress",
        "unsigned",
      );
  });

  it("offers exactly two choices in the browser language", () => {
    const page = nativeConsentPage({
      action: "/api/auth/native/browser/x/decision",
      verification: "12345678",
      approve: { decision: "approve-workspace", csrf: "a" },
      deny: { decision: "deny", csrf: "b" },
      extra: [],
      language: "ru-RU,ru;q=0.9",
    });
    expect(page.match(/<button/g)).toHaveLength(2);
    expect(page).toContain("12345678");
    expect(page).toContain('lang="ru"');
  });
});

describe("native workspace operations", () => {
  const chat = { streamMessage: jest.fn(), getChatHistory: jest.fn() };
  const workspace = {
    patchConversation: jest.fn(),
    conversations: jest.fn(),
    stop: jest.fn(),
  };
  const operations = new NativeWorkspaceOperations(
    chat as unknown as ChatController,
    workspace as unknown as WorkspaceController,
    {} as VoiceController,
    new PricingService(),
    {} as IntegrationsService,
  );
  beforeEach(() => jest.resetAllMocks());

  it("passes only the authenticated account and drops private columns", async () => {
    workspace.conversations.mockResolvedValue({
      items: [{ id: 5, title: "A", userId: 41, publicId: "secret" }],
      hasMore: false,
    });
    const result = await operations.run(41, "conversations-list", {
      search: "a",
    });
    expect(workspace.conversations).toHaveBeenCalledWith(
      { user: { id: 41 }, headers: {} },
      { search: "a", limit: 50 },
    );
    expect(JSON.stringify(result)).not.toMatch(/userId|publicId|secret/);
  });

  it("rejects foreign fields before any service call", async () => {
    await expect(
      operations.run(41, "conversations-update", { id: 5, userId: 9 }),
    ).rejects.toThrow("unexpected_field");
    await expect(
      operations.run(41, "conversations-update", { id: "5" }),
    ).rejects.toThrow("invalid_id");
    expect(workspace.patchConversation).not.toHaveBeenCalled();
  });

  it("reports older history from the shared reader", async () => {
    chat.getChatHistory.mockImplementation(
      async (_id, _caller, _before, _limit, reply) => {
        reply.header("X-Has-More", "1");
        return [
          {
            id: 1,
            sender: "user",
            content: "hi",
            files: [{ name: "a.txt", mime_type: "text/plain", data: "eA==" }],
          },
        ];
      },
    );
    const result = await operations.run(41, "conversations-messages", {
      id: 5,
    });
    expect(result).toMatchObject({
      hasMore: true,
      items: [{ files: [{ name: "a.txt", mimeType: "text/plain" }] }],
    });
    expect(JSON.stringify(result)).not.toContain("eA==");
  });

  it("validates a turn and requires a retry key", async () => {
    const reply = {} as never;
    await expect(
      operations.stream(41, { message: "x", model: "auto" }, reply),
    ).rejects.toThrow("invalid_request");
    await expect(
      operations.stream(
        41,
        { message: "x", model: "auto", clientRequestId: uuid, voice: true },
        reply,
      ),
    ).rejects.toThrow("unexpected_field");
    await operations.stream(
      41,
      { message: "x", model: "auto", clientRequestId: uuid },
      reply,
    );
    expect(chat.streamMessage).toHaveBeenCalledTimes(1);
  });
});
