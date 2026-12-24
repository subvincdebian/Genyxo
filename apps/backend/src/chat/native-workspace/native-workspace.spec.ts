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
import type { SkillsController } from "../skills/skills.controller";
import { NativeWorkspaceOperations } from "./native-workspace-operations";
import { NATIVE_WORKSPACE_OPERATIONS } from "./native-workspace-routes";
import { ChatModule } from "../chat.module";
import {
  NativeWorkspaceGuard,
  NativeWorkspaceModule,
} from "./native-workspace.module";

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
    library: jest.fn(),
    createLibrary: jest.fn(),
    updateProject: jest.fn(),
    pins: jest.fn(),
    updatePin: jest.fn(),
    stop: jest.fn(),
    plugins: jest.fn(),
    createConnection: jest.fn(),
    presets: jest.fn(),
    updatePreset: jest.fn(),
    deletePreset: jest.fn(),
  };
  const integrations = { connectToken: jest.fn(), updateSettings: jest.fn() };
  const skills = {
    installed: jest.fn(),
    catalog: jest.fn(),
    detail: jest.fn(),
    install: jest.fn(),
    enable: jest.fn(),
    remove: jest.fn(),
  };
  const voice = { speak: jest.fn() };
  const operations = new NativeWorkspaceOperations(
    chat as unknown as ChatController,
    workspace as unknown as WorkspaceController,
    voice as unknown as VoiceController,
    new PricingService(),
    integrations as unknown as IntegrationsService,
    skills as unknown as SkillsController,
  );
  beforeEach(() => jest.resetAllMocks());

  it("speaks validated text only and limits each account", async () => {
    voice.speak.mockResolvedValue({ audio: "AA==", mimeType: "audio/L16" });
    const say = (account: number, input: object) =>
      operations.run(account, "voice-speak", input);
    await expect(say(41, { text: "x".repeat(1_201) })).rejects.toThrow();
    await expect(say(41, { text: "Hi", voice: "Nobody" })).rejects.toThrow();
    expect(voice.speak).not.toHaveBeenCalled();
    for (let index = 0; index < 120; index += 1)
      await say(41, { text: "Hi", voice: "Kore" });
    await expect(say(41, { text: "Hi" })).rejects.toMatchObject({
      status: 429,
    });
    await expect(say(42, { text: "Hi" })).resolves.toEqual({
      audio: "AA==",
      mimeType: "audio/L16",
    });
  });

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

  it("passes library sorting to the shared reader", async () => {
    workspace.library.mockResolvedValue({ items: [], hasMore: false });
    await operations.run(41, "library-list", { tab: "all", sort: "name" });
    expect(workspace.library).toHaveBeenCalledWith(
      { user: { id: 41 }, headers: {} },
      { tab: "all", sort: "name" },
    );
  });

  it("changes only the named project marks of the signed-in account", async () => {
    workspace.updateProject.mockResolvedValue({
      id: 3,
      userId: 41,
      name: "Site",
      files: [],
      archivedAt: null,
      unread: true,
      muted: false,
      repository: "acme/site",
    });
    const result = await operations.run(41, "projects-save", {
      id: 3,
      unread: true,
      repository: "acme/site",
      libraryIds: [8],
    });
    expect(workspace.updateProject).toHaveBeenCalledWith(
      { user: { id: 41 }, headers: {} },
      3,
      { unread: true, repository: "acme/site", libraryIds: [8] },
    );
    expect(result).toMatchObject({ unread: true, repository: "acme/site" });
    expect(JSON.stringify(result)).not.toContain("userId");
  });

  it("keeps pins and library uploads inside the signed-in account", async () => {
    const caller = { user: { id: 41 }, headers: {} };
    workspace.createLibrary.mockResolvedValue({ id: 9, userId: 41, name: "a" });
    await operations.run(41, "pins-list", {});
    await operations.run(41, "pins-save", {
      kind: "task",
      id: "a",
      pinned: true,
    });
    expect(workspace.pins).toHaveBeenCalledWith(caller);
    expect(workspace.updatePin).toHaveBeenCalledWith(caller, {
      kind: "task",
      id: "a",
      pinned: true,
    });
    const created = await operations.run(41, "library-create", {
      name: "a",
      type: "document",
      content: "text",
    });
    expect(JSON.stringify(created)).not.toContain("userId");
    await expect(
      operations.run(41, "pins-save", { kind: "task", id: "a", userId: 9 }),
    ).rejects.toThrow("unexpected_field");
    await expect(
      operations.run(41, "library-create", {
        name: "a",
        url: "https://x.test",
      }),
    ).rejects.toThrow("unexpected_field");
    expect(workspace.updatePin).toHaveBeenCalledTimes(1);
    expect(workspace.createLibrary).toHaveBeenCalledTimes(1);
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

  it("connects a plugin with a key and never returns the key", async () => {
    const fields = { token: "synthetic" };
    await expect(
      operations.run(41, "plugins-token", { id: "stripe", fields }),
    ).resolves.toEqual({ success: true });
    expect(integrations.connectToken).toHaveBeenCalledWith(41, "stripe", {
      fields,
    });
    await expect(
      operations.run(41, "plugins-token", { id: "../x", fields }),
    ).rejects.toThrow("invalid_id");
    await expect(
      operations.run(41, "plugins-token", { id: "stripe", fields: "x" }),
    ).rejects.toThrow("invalid_request");
    await operations.run(41, "plugins-settings", {
      id: "stripe",
      policy: "low-risk",
    });
    expect(integrations.updateSettings).toHaveBeenCalledWith(41, "stripe", {
      policy: "low-risk",
    });
    expect(integrations.connectToken).toHaveBeenCalledTimes(1);
  });

  it("passes catalogue skill calls for the caller and rejects bad input", async () => {
    skills.catalog.mockResolvedValue({ items: [], hasMore: false });
    await operations.run(41, "skills-catalog", { view: "trending", page: 1 });
    expect(skills.catalog.mock.calls[0][0].user.id).toBe(41);
    await expect(
      operations.run(41, "skills-catalog", { view: "private" }),
    ).rejects.toThrow("invalid_request");
    await expect(
      operations.run(41, "skills-install", { id: "a/b/c", hash: "x" }),
    ).rejects.toThrow("invalid_request");
    await expect(
      operations.run(41, "skills-enable", {
        id: "a/b/c",
        enabled: true,
        userId: 7,
      }),
    ).rejects.toThrow("invalid_request");
    expect(skills.install).not.toHaveBeenCalled();
    expect(skills.enable).not.toHaveBeenCalled();
  });

  it("lists connections and skills without private columns", async () => {
    workspace.plugins.mockResolvedValue({
      connections: [{ id: 3, name: "API", userId: 41, secret: "s" }],
    });
    workspace.presets.mockResolvedValue({
      items: [{ id: -1, name: "Clear writing", isPublic: true, userId: 41 }],
    });
    const result = [
      await operations.run(41, "connections-list", {}),
      await operations.run(41, "skills-list", {}),
    ];
    expect(JSON.stringify(result)).not.toMatch(/userId|secret/);
    expect(result[1]).toMatchObject({ items: [{ id: -1, isPublic: true }] });
    await expect(
      operations.run(41, "connections-save", { name: "a", pluginId: "github" }),
    ).rejects.toThrow("unexpected_field");
    await expect(
      operations.run(41, "skills-save", { id: -1, name: "x" }),
    ).rejects.toThrow("invalid_id");
    await expect(
      operations.run(41, "skills-save", { name: "x", isPublic: true }),
    ).rejects.toThrow("unexpected_field");
    await expect(
      operations.run(41, "skills-delete", { id: -1 }),
    ).rejects.toThrow("invalid_id");
    expect(workspace.createConnection).not.toHaveBeenCalled();
    expect(workspace.deletePreset).not.toHaveBeenCalled();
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

describe("native workspace module", () => {
  it("can resolve every dependency of the operations it serves", () => {
    const key = () => randomBytes(32).toString("base64url");
    const module = NativeWorkspaceModule.forAccount(
      { module: class {} },
      {
        GENYXO_NATIVE_WORKSPACE: "1",
        GENYXO_REAL_NATIVE_ACCOUNT: "1",
        GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
        FRONTEND_URL: origin,
        JWT_SECRET: key(),
        GENYXO_NATIVE_BFF_KEY: key(),
        GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL: key(),
        NODE_ENV: "production",
        REDIS_URL: "rediss://redis.invalid",
      },
    );
    const available = new Set<unknown>([
      ...(module.providers ?? []),
      ...Reflect.getMetadata("exports", ChatModule),
    ]);
    const missing = Reflect.getMetadata(
      "design:paramtypes",
      NativeWorkspaceOperations,
    )
      .filter((item: { name: string }) =>
        /^(Skills|Voice|Chat|Workspace)/.test(item.name),
      )
      .filter((item: unknown) => !available.has(item))
      .map((item: { name: string }) => item.name);
    expect(module.providers?.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});
