import { ForbiddenException } from "@nestjs/common";
import { LimitsModule } from "../../common/limits/limits.module";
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
import { IntegrationsModule } from "../../integrations/integrations.module";
import type { IntegrationsService } from "../../integrations/integrations.service";
import type { IntegrationToolsService } from "../../integrations/integration-tools.service";
import { BadRequestException } from "@nestjs/common";
import type { ArtifactsService } from "../artifacts/artifacts.service";
import type { OwnKeysService } from "../own-keys/own-keys.service";
import type { ChatController } from "../chat.controller";
import { PricingService } from "../pricing.service";
import type { ChatService } from "../chat.service";
import type { VoiceController } from "../voice/voice.controller";
import type { WorkspaceController } from "../workspace/workspace.controller";
import type { SkillsController } from "../skills/skills.controller";
import type { ShareService } from "../share/share.service";
import type { RemoteService } from "../remote/remote.service";
import {
  emptyConversationState,
  type ConversationStateService,
} from "../workspace/conversation-state.service";
import { BillingModule } from "../../billing/billing.module";
import type { BillingService } from "../../billing/billing.service";
import { InvoicesModule } from "../../invoices/invoices.module";
import type { InvoicesService } from "../../invoices/invoices.service";
import { NotificationsModule } from "../../notifications/notifications.module";
import type { NotificationsService } from "../../notifications/notifications.service";
import { NativeAccountProfileModule } from "../../profile/native-account-profile.module";
import { ProfileModule } from "../../profile/profile.module";
import { AccountDataModule } from "../../account-data/account-data.module";
import type { AccountDataService } from "../../account-data/account-data.service";
import type { AccountDeletionService } from "../../account-data/account-deletion.service";
import type { ProfileService } from "../../profile/profile.service";
import { UsersModule } from "../../users/users.module";
import type { UsersService } from "../../users/users.service";
import { NativeWorkspaceOperations } from "./native-workspace-operations";
import type { HandoffService } from "../handoff/handoff.service";
import type { TextHelpService } from "../canvas/text-help.service";
import type { MeetingsService } from "../meetings/meetings.service";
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
    conversationKey: jest.fn(),
    conversations: jest.fn(),
    library: jest.fn(),
    createLibrary: jest.fn(),
    updateProject: jest.fn(),
    pins: jest.fn(),
    updatePin: jest.fn(),
    listTrash: jest.fn(),
    restoreTrash: jest.fn(),
    scheduledRuns: jest.fn(),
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
  const chats = { compactConversation: jest.fn() };
  const states = {
    of: jest.fn(),
    ofMany: jest.fn(),
    place: jest.fn(),
    mark: jest.fn(),
    fork: jest.fn(),
  };
  const shares = { status: jest.fn(), share: jest.fn(), unshare: jest.fn() };
  const remote = { open: jest.fn(), sync: jest.fn(), close: jest.fn() };
  const users = {
    findOneById: jest.fn(),
    interactionSettings: jest.fn(),
    revokeDevice: jest.fn(),
    updateUser: jest.fn(),
    avatarPicture: jest.fn(),
    getUserTransactions: jest.fn(),
  };
  const profile = {
    security: jest.fn(),
    updateInteractionSettings: jest.fn(),
    disconnectSession: jest.fn(),
    revokeSessions: jest.fn(),
  };
  const billing = { purchases: jest.fn() };
  const invoices = { pdfFor: jest.fn() };
  const data = {
    devices: jest.fn(),
    renameDevice: jest.fn(),
    shared: jest.fn(),
    files: jest.fn(),
    ratings: jest.fn(),
    usage: jest.fn(),
    export: jest.fn(),
  };
  const owner = { require: jest.fn(), ask: jest.fn(), confirm: jest.fn() };
  const deletion = {
    status: jest.fn(),
    request: jest.fn(),
    cancel: jest.fn(),
    tellAboutExport: jest.fn(),
    owner,
  };
  const artifacts = {
    get: jest.fn(),
    save: jest.fn(),
    versions: jest.fn(),
    version: jest.fn(),
    export: jest.fn(),
    addImage: jest.fn(),
    remove: jest.fn(),
  };
  const texts = { help: jest.fn() };
  const meetings = { part: jest.fn(), summary: jest.fn() };
  const handoff = { get: jest.fn(), open: jest.fn(), save: jest.fn() };
  const ownKeys = {
    list: jest.fn(),
    save: jest.fn(),
    refresh: jest.fn(),
    remove: jest.fn(),
  };
  const plugins = { get: jest.fn(), confirm: jest.fn(), cancel: jest.fn() };
  const operations = new NativeWorkspaceOperations(
    chat as unknown as ChatController,
    workspace as unknown as WorkspaceController,
    voice as unknown as VoiceController,
    new PricingService(),
    integrations as unknown as IntegrationsService,
    skills as unknown as SkillsController,
    chats as unknown as ChatService,
    states as unknown as ConversationStateService,
    shares as unknown as ShareService,
    remote as unknown as RemoteService,
    users as unknown as UsersService,
    profile as unknown as ProfileService,
    billing as unknown as BillingService,
    invoices as unknown as InvoicesService,
    { getUserNotifications: jest.fn() } as unknown as NotificationsService,
    data as unknown as AccountDataService,
    deletion as unknown as AccountDeletionService,
    artifacts as unknown as ArtifactsService,
    texts as unknown as TextHelpService,
    meetings as unknown as MeetingsService,
    handoff as unknown as HandoffService,
    ownKeys as unknown as OwnKeysService,
    plugins as unknown as IntegrationToolsService,
  );
  beforeEach(() => {
    jest.resetAllMocks();
    states.ofMany.mockResolvedValue(new Map());
    states.of.mockResolvedValue(emptyConversationState);
  });

  it("gives a file link that names its owner", async () => {
    const id = "6c1f6f1e-2c39-4b7e-9f8e-1d6b9b7a0c11";
    process.env.JWT_SECRET ??= "s".repeat(40);
    const answer = (await operations.run(41, "media-link", { id })) as {
      path: string;
    };
    expect(answer.path).toContain(`/api/chat/media/${id}?until=`);
    await expect(
      operations.run(41, "media-link", { id: "../users" }),
    ).rejects.toThrow();
  });

  it("answers a plugin's confirmation card for its owner only", async () => {
    const id = "6c1f6f1e-2c39-4b7e-9f8e-1d6b9b7a0c11";
    await operations.run(41, "plugin-action", { id, action: "status" });
    expect(plugins.get).toHaveBeenCalledWith(41, id);
    await operations.run(41, "plugin-action", { id, action: "confirm" });
    expect(plugins.confirm).toHaveBeenCalledWith(41, id);
    for (const body of [
      { id, action: "run" },
      { id: "1", action: "confirm" },
      { id, action: "confirm", userId: 2 },
    ])
      await expect(operations.run(41, "plugin-action", body)).rejects.toThrow();
    expect(plugins.confirm).toHaveBeenCalledTimes(1);
  });

  it("passes selected text on for the signed-in person only", async () => {
    texts.help.mockResolvedValue({ text: "hello", spent: 1 });
    const body = { text: "helo", action: "fix", language: "en" };
    await operations.run(41, "text-help", body);
    expect(texts.help).toHaveBeenCalledWith(41, expect.objectContaining(body));
    await expect(
      operations.run(41, "text-help", { ...body, action: "shell" }),
    ).rejects.toThrow();
    expect(texts.help).toHaveBeenCalledTimes(1);
  });

  it("charges meeting sound to the signed-in person and checks its shape", async () => {
    const body = {
      meeting: "0b5f0c1e-0000-4000-8000-000000000001",
      part: 0,
      audio: "a".repeat(32),
      mimeType: "audio/webm;codecs=opus",
    };
    await operations.run(41, "meeting-part", body);
    expect(meetings.part).toHaveBeenCalledWith(
      41,
      expect.objectContaining(body),
    );
    await expect(
      operations.run(41, "meeting-part", { ...body, meeting: "x" }),
    ).rejects.toThrow();
    await expect(
      operations.run(41, "meeting-summary", { text: "Hi", language: "xx" }),
    ).rejects.toThrow();
    expect(meetings.summary).not.toHaveBeenCalled();
  });

  it("keeps drafts to the signed-in person and refuses odd places", async () => {
    const device = {
      deviceId: "6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
      device: "windows",
    };
    const body = { ...device, place: "12", text: "Hello" };
    await operations.run(41, "handoff-save", body);
    expect(handoff.save).toHaveBeenCalledWith(
      41,
      expect.objectContaining(body),
    );
    for (const wrong of [
      { ...body, place: "../1" },
      { ...body, device: "toaster" },
      { ...body, files: [{ name: "a", mimeType: "", size: 1, data: "<>" }] },
    ])
      await expect(operations.run(41, "handoff-save", wrong)).rejects.toThrow();
    await expect(
      operations.run(41, "handoff-open", { ...device, conversationId: 0 }),
    ).rejects.toThrow();
    expect(handoff.save).toHaveBeenCalledTimes(1);
  });

  it("manages own API keys only for the signed-in person", async () => {
    ownKeys.save.mockResolvedValue({ items: [], models: [] });
    await operations.run(7, "keys-save", {
      provider: "openai",
      apiKey: "sk-test",
    });
    expect(ownKeys.save).toHaveBeenCalledWith(7, "openai", "sk-test", {
      apiKey: "sk-test",
    });
    await operations.run(7, "keys-delete", { provider: "google" });
    expect(ownKeys.remove).toHaveBeenCalledWith(7, "google");
    await expect(
      operations.run(7, "keys-save", {
        provider: "https://example.com",
        apiKey: "sk-test",
      }),
    ).rejects.toThrow("invalid_request");
    await expect(operations.run(7, "keys-list", { userId: 8 })).rejects.toThrow(
      "unexpected_field",
    );
  });

  it("scopes files to the signed-in person and returns bytes as text", async () => {
    artifacts.export.mockResolvedValue({
      name: "Lab.pdf",
      mime: "application/pdf",
      data: Buffer.from("%PDF"),
    });
    await expect(
      operations.run(41, "artifacts-export", { id: "a", format: "pdf" }),
    ).resolves.toEqual({
      name: "Lab.pdf",
      mime: "application/pdf",
      data: Buffer.from("%PDF").toString("base64"),
    });
    expect(artifacts.export).toHaveBeenCalledWith(41, "a", "pdf");
    await operations.run(41, "artifacts-save", { id: "a", content: "x" });
    expect(artifacts.save).toHaveBeenCalledWith(41, { id: "a", content: "x" });
    await expect(
      operations.run(41, "artifacts-save", { id: "a", userId: 2 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("scopes account data to the signed-in person and checks every field", async () => {
    data.shared.mockResolvedValue({
      items: [{ conversationId: 3, title: "A", path: "/share/tok" }],
    });
    await expect(operations.run(41, "account-shares", {})).resolves.toEqual({
      items: [
        { conversationId: 3, title: "A", url: "https://genyxo.com/share/tok" },
      ],
    });
    data.export.mockResolvedValue({ items: [], next: null });
    await operations.run(41, "account-export", { part: "chats", after: 5 });
    expect(data.export).toHaveBeenCalledWith(
      41,
      expect.objectContaining({ part: "chats", after: 5 }),
    );
    for (const [operation, input] of [
      ["account-export", { part: "passwords" }],
      ["account-export", { part: "chats", userId: 2 }],
      ["account-usage", { from: "today", to: "today" }],
      ["account-deletion", { action: "now" }],
      ["account-deletion", { action: "status", userId: 2 }],
    ] as const)
      await expect(operations.run(41, operation, input)).rejects.toMatchObject({
        status: 400,
      });
    await operations.run(41, "account-deletion", {
      action: "request",
      email: "a@example.test",
    });
    expect(deletion.request).toHaveBeenCalledWith(41, "a@example.test");
    expect(deletion.cancel).not.toHaveBeenCalled();
    owner.require.mockRejectedValue(new ForbiddenException("code"));
    for (const [operation, input] of [
      ["account-export", { part: "chats", after: 5 }],
      ["account-deletion", { action: "request", email: "a@example.test" }],
    ] as const)
      await expect(operations.run(41, operation, input)).rejects.toMatchObject({
        status: 403,
      });
    expect(data.export).toHaveBeenCalledTimes(1);
    expect(deletion.request).toHaveBeenCalledTimes(1);
    owner.require.mockReset();
    await operations.run(41, "account-proof", {});
    expect(owner.ask).toHaveBeenCalledWith(41, "app");
    await operations.run(41, "account-proof", { code: "123456" });
    expect(owner.confirm).toHaveBeenCalledWith(41, "app", "123456");
  });

  it("shows the account without the password hash, tokens or the picture itself", async () => {
    users.findOneById.mockResolvedValue({
      id: 41,
      credits: "12.5",
      avatar: "data:image/png;base64,AA==",
      password: "hash",
    });
    profile.security.mockResolvedValue({
      hasPassword: true,
      emailVerified: true,
      providers: ["Google"],
    });
    await expect(operations.run(41, "account-overview", {})).resolves.toEqual({
      credits: 12.5,
      hasAvatar: true,
      hasPassword: true,
      emailVerified: true,
      providers: ["Google"],
    });
  });

  it("closes only the caller's session and disconnects its live sockets", async () => {
    const id = "b".repeat(64);
    users.revokeDevice.mockResolvedValue([id]);
    await operations.run(41, "session-revoke", { id });
    expect(users.revokeDevice).toHaveBeenCalledWith(41, id);
    expect(profile.disconnectSession).toHaveBeenCalledWith(id);
    await expect(
      operations.run(41, "session-revoke", { id: "../42" }),
    ).rejects.toThrow("invalid_id");
    expect(users.revokeDevice).toHaveBeenCalledTimes(1);
  });

  it("saves only known interaction settings and an uploaded picture", async () => {
    profile.updateInteractionSettings.mockResolvedValue({ voice: "Puck" });
    await expect(
      operations.run(41, "interactions-save", { voice: "Puck" }),
    ).resolves.toMatchObject({ voice: "Puck", shortcuts: null });
    await expect(
      operations.run(41, "interactions-save", { voice: "Nobody" }),
    ).rejects.toThrow("invalid_request");
    await expect(
      operations.run(41, "interactions-save", { role: "ADMIN" }),
    ).rejects.toThrow("unexpected_field");
    await expect(
      operations.run(41, "avatar-save", {
        avatar: "https://example.org/track.png",
      }),
    ).rejects.toThrow("invalid_request");
    expect(users.updateUser).not.toHaveBeenCalled();
  });

  it("shows the picture of the caller and saves only a valid name", async () => {
    users.avatarPicture.mockResolvedValue({
      type: "image/png",
      body: Buffer.from("png"),
    });
    await expect(operations.run(41, "account-avatar", {})).resolves.toEqual({
      mimeType: "image/png",
      data: "cG5n",
    });
    expect(users.avatarPicture).toHaveBeenCalledWith(41);
    await operations.run(41, "name-save", { name: " Ada " });
    expect(users.updateUser).toHaveBeenCalledWith(41, { name: "Ada" });
    users.updateUser.mockClear();
    for (const input of [{}, { name: "a" }, { name: "   " }])
      await expect(operations.run(41, "name-save", input)).rejects.toThrow(
        "invalid_request",
      );
    await expect(
      operations.run(41, "name-save", { name: "Ada", role: "ADMIN" }),
    ).rejects.toThrow("unexpected_field");
    expect(users.updateUser).not.toHaveBeenCalled();
  });

  it("returns purchases without payment internals and a receipt of the caller", async () => {
    billing.purchases.mockResolvedValue({
      items: [{ id: 7, pack: "Pro", credits: 10, packId: 2, externalId: "x" }],
    });
    const { items } = (await operations.run(41, "account-purchases", {})) as {
      items: Record<string, unknown>[];
    };
    expect(items[0]).not.toHaveProperty("externalId");
    invoices.pdfFor.mockResolvedValue({
      invoice: { number: "GX-1" },
      pdf: Buffer.from("pdf"),
    });
    await expect(
      operations.run(41, "account-receipt", { id: 7 }),
    ).resolves.toEqual({ number: "GX-1", data: "cGRm" });
    expect(invoices.pdfFor).toHaveBeenCalledWith(41, 7);
  });

  it("shares a snapshot link on the public site and never a token alone", async () => {
    shares.share.mockResolvedValue({
      shared: true,
      token: "secret",
      path: "/share/abc",
      sharedAt: "now",
      upToDate: true,
    });
    await expect(
      operations.run(41, "conversations-share", { id: 5, action: "create" }),
    ).resolves.toEqual({
      shared: true,
      url: "https://genyxo.com/share/abc",
      sharedAt: "now",
      upToDate: true,
    });
    expect(shares.share).toHaveBeenCalledWith(41, 5);
    await expect(
      operations.run(41, "conversations-share", { id: 5, action: "publish" }),
    ).rejects.toThrow();
  });

  it("copies a private chat link without making the chat public", async () => {
    workspace.conversationKey.mockResolvedValue({ publicId: "abc" });
    await expect(
      operations.run(41, "conversations-share", { id: 5, action: "link" }),
    ).resolves.toEqual({ url: "https://genyxo.com/c/abc" });
    expect(workspace.conversationKey).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ id: 41 }) }),
      5,
    );
    expect(shares.share).not.toHaveBeenCalled();
  });

  it("hands the one-time code only in the part of the link that stays local", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    remote.open.mockResolvedValue({ code: "abc", codeUntil: 1, until: 2 });
    await expect(
      operations.run(41, "remote-open", { id, title: "Chat" }),
    ).resolves.toEqual({
      codeUntil: 1,
      until: 2,
      url: `https://genyxo.com/remote/${id}#abc`,
    });
    expect(remote.open).toHaveBeenCalledWith(41, id, "Chat");
    await expect(
      operations.run(41, "remote-sync", { id, mode: "full" }),
    ).rejects.toThrow();
  });

  it("forks and marks only as the caller, with checked ids", async () => {
    states.fork.mockResolvedValue({ id: 9, title: "Copy", userId: 41 });
    await expect(
      operations.run(41, "conversations-fork", {
        id: 5,
        messageId: 7,
        title: "Copy",
      }),
    ).resolves.toEqual(expect.objectContaining({ id: 9, title: "Copy" }));
    expect(states.fork).toHaveBeenCalledWith(41, 5, {
      title: "Copy",
      messageId: 7,
    });
    await expect(
      operations.run(41, "conversations-mark", { id: 5, messageId: "7" }),
    ).rejects.toThrow();
    expect(states.mark).not.toHaveBeenCalled();
  });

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

  it("compacts only the caller's chat and limits repeats", async () => {
    const usage = { used: 900, limit: 100_000, compacted: true };
    chats.compactConversation.mockResolvedValue(usage);
    const compact = (id: unknown) =>
      operations.run(41, "conversations-compact", { id });
    await expect(compact("5")).rejects.toThrow();
    for (let index = 0; index < 6; index += 1)
      await expect(compact(5)).resolves.toEqual(usage);
    expect(chats.compactConversation).toHaveBeenCalledWith(41, 5);
    await expect(compact(5)).rejects.toMatchObject({ status: 429 });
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

  it("reads the trash and task runs of the caller and restores by a strict request", async () => {
    const caller = { user: { id: 41 }, headers: {} };
    workspace.listTrash.mockResolvedValue({ days: 30, items: [] });
    workspace.scheduledRuns.mockResolvedValue({ items: [] });
    workspace.restoreTrash.mockResolvedValue({ success: true });
    await operations.run(41, "trash-list", {});
    await operations.run(41, "trash-restore", { kind: "chat", id: 5 });
    await operations.run(41, "scheduled-runs", { id: 9 });
    expect(workspace.listTrash).toHaveBeenCalledWith(caller);
    expect(workspace.restoreTrash).toHaveBeenCalledWith(caller, "chat", 5);
    expect(workspace.scheduledRuns).toHaveBeenCalledWith(caller, 9);
    for (const [operation, input] of [
      ["trash-list", { userId: 2 }],
      ["trash-restore", { kind: "user", id: 5 }],
      ["trash-restore", { kind: "chat", id: "5" }],
      ["trash-restore", { kind: "chat", id: 5, userId: 2 }],
      ["scheduled-runs", { id: 0 }],
    ] as const)
      await expect(operations.run(41, operation, input)).rejects.toThrow(
        BadRequestException,
      );
    expect(workspace.restoreTrash).toHaveBeenCalledTimes(1);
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

  it("lists and saves the documents of one chat", async () => {
    const caller = { user: { id: 41 }, headers: {} };
    const row = { id: 9, userId: 41, name: "a.md", conversationId: 5 };
    workspace.createLibrary.mockResolvedValue(row);
    workspace.library.mockResolvedValue({ items: [row], hasMore: false });
    const page = await operations.run(41, "library-list", {
      conversationId: 5,
    });
    expect(workspace.library).toHaveBeenCalledWith(caller, {
      conversationId: 5,
    });
    expect(page).toMatchObject({ items: [{ conversationId: 5 }] });
    const input = {
      name: "a.md",
      type: "document",
      content: "text",
      conversationId: 5,
    };
    await operations.run(41, "library-create", input);
    expect(workspace.createLibrary).toHaveBeenCalledWith(caller, input);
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

describe("native account profile", () => {
  const key = () => randomBytes(32).toString("base64url");
  const env = (extra: Record<string, string>) => ({
    GENYXO_REAL_NATIVE_ACCOUNT: "1",
    GENYXO_REAL_NATIVE_ACCOUNT_INGRESS: "verified-canonical-site-bff",
    FRONTEND_URL: origin,
    JWT_SECRET: key(),
    GENYXO_NATIVE_BFF_KEY: key(),
    GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL: key(),
    NODE_ENV: "production",
    REDIS_URL: "rediss://redis.invalid",
    ...extra,
  });

  it("is served with the workspace and needs no separate setting", () => {
    const served = (extra: Record<string, string>) =>
      NativeAccountProfileModule.forAccount({ module: class {} }, env(extra))
        .controllers?.length ?? 0;
    expect(served({})).toBe(0);
    expect(served({ GENYXO_NATIVE_WORKSPACE: "1" })).toBe(1);
    expect(served({ GENYXO_NATIVE_PROFILE_USAGE: "1" })).toBe(1);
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
      ...[
        ChatModule,
        IntegrationsModule,
        NotificationsModule,
        UsersModule,
        ProfileModule,
        AccountDataModule,
        LimitsModule,
        BillingModule,
        InvoicesModule,
      ].flatMap((item) => Reflect.getMetadata("exports", item)),
    ]);
    const missing = Reflect.getMetadata(
      "design:paramtypes",
      NativeWorkspaceOperations,
    )
      .filter((item: unknown) => !available.has(item))
      .map((item: { name: string }) => item.name);
    expect(module.providers?.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});
