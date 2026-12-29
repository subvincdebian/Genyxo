import { ConfigService } from "@nestjs/config";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { QueryFailedError } from "typeorm";
import { ChatController } from "../chat.controller";
import { ModelType } from "../pricing.service";
import { WorkspaceService } from "./workspace.service";

// Persistence is an injected boundary; the fake retains actual mutations so
// assertions verify resulting state rather than calls to repository mocks.
function repository(initial: any[] = []) {
  const rows = initial;
  const matches = (row: any, where: any) =>
    Object.entries(where).every(([key, value]) => row[key] === value);
  const primaryRead = jest.fn(
    async ({ where }: any) => rows.find((row) => matches(row, where)) || null,
  );
  const release = jest.fn(async () => undefined);
  let duplicate = () =>
    Object.assign(new Error("duplicate"), {
      code: "ER_DUP_ENTRY",
      sqlMessage:
        "Duplicate entry 'fixture' for key 'chat_workspace_records.UQ_workspace_owner_key'",
    }) as Error;
  return {
    rows,
    primaryRead,
    release,
    manager: {
      connection: {
        createQueryRunner: jest.fn(() => ({
          manager: { getRepository: () => ({ findOne: primaryRead }) },
          connect: async () => undefined,
          release,
        })),
      },
    },
    setDuplicateFactory: (factory: () => Error) => {
      duplicate = factory;
    },
    create: (data: any) => ({ ...data }),
    findOne: async ({ where, withDeleted }: any) =>
      rows.find(
        (row) => (withDeleted || !row.deletedAt) && matches(row, where),
      ) || null,
    find: async ({ where = {}, withDeleted }: any = {}) =>
      rows.filter(
        (row) => (withDeleted || !row.deletedAt) && matches(row, where),
      ),
    metadata: {
      columns: ["id", "name", "files", "fileList"].map((propertyName) => ({
        propertyName,
      })),
    },
    save: async (input: any) => {
      const saveOne = (row: any) => {
        if (!row.id) {
          row.id = Math.max(0, ...rows.map((old) => Number(old.id) || 0)) + 1;
          rows.push(row);
        } else if (!rows.some((old) => old.id === row.id)) rows.push(row);
        return row;
      };
      return Array.isArray(input) ? input.map(saveOne) : saveOne(input);
    },
    insert: async (row: any) => {
      if (
        rows.some(
          (old) =>
            old.userId === row.userId &&
            old.kind === row.kind &&
            old.recordKey === row.recordKey,
        )
      )
        throw duplicate();
      row.id = rows.length + 1;
      rows.push(row);
      return { identifiers: [{ id: row.id }] };
    },
    upsert: async (row: any, keys: string[]) => {
      const old = rows.find((item) =>
        keys.every((key) => item[key] === row[key]),
      );
      if (old) Object.assign(old, row);
      else rows.push({ ...row, id: rows.length + 1 });
    },
    update: async (where: any, patch: any) => {
      const selected = rows.filter((row) => matches(row, where));
      selected.forEach((row) => Object.assign(row, patch));
      return { affected: selected.length };
    },
    delete: async (where: any) => {
      const index = rows.findIndex((row) => matches(row, where));
      if (index < 0) return { affected: 0 };
      rows.splice(index, 1);
      return { affected: 1 };
    },
  };
}

describe("Workspace ownership and shared context", () => {
  let service: WorkspaceService;
  let conversations: ReturnType<typeof repository>;
  let records: ReturnType<typeof repository>;
  let projects: ReturnType<typeof repository>;
  let library: ReturnType<typeof repository>;
  let media: ReturnType<typeof repository>;
  it("includes response preferences even when saved memory is disabled", async () => {
    records.rows.push({
      id: 91,
      userId: 1,
      kind: "preferences",
      recordKey: "default",
      data: {
        memory: false,
        customInstructions: "Prefer short examples",
        responseLanguage: "uk",
      },
    });
    records.rows.push({
      id: 92,
      userId: 1,
      kind: "memory",
      recordKey: "secret",
      data: { content: "Do not include this memory" },
    });
    const context = await service.getAdditionalContext(1, 4, 7);
    expect(context).toContain("Prefer short examples");
    expect(context).toContain("Preferred response language: uk");
    expect(context).not.toContain("Do not include this memory");
  });
  it("keeps a sidebar layout and refuses unknown or repeated sections", async () => {
    await expect(
      service.savePreferences(1, {
        sidebar: { order: ["library", "projects"], hidden: ["plugins"] },
      }),
    ).resolves.toMatchObject({
      sidebar: { order: ["library", "projects"], hidden: ["plugins"] },
    });
    for (const sidebar of [
      null,
      { order: ["library"] },
      { order: ["admin"], hidden: [] },
      { order: [], hidden: ["library", "library"] },
    ])
      await expect(service.savePreferences(1, { sidebar })).rejects.toThrow(
        "Invalid sidebar",
      );
  });
  beforeEach(() => {
    conversations = repository([
      {
        id: 4,
        userId: 1,
        title: "Fallback",
        titleSource: "fallback",
        titleVersion: 0,
        titleStatus: "idle",
        projectId: 7,
        presetId: null,
        updatedAt: new Date(0),
        lastActivityAt: new Date(0),
      },
    ]);
    records = repository();
    projects = repository([
      { id: 7, userId: 1, name: "Owned", presetId: null },
    ]);
    library = repository([
      { id: 2, userId: 1, name: "Saved", isFavorite: false, folderId: null },
    ]);
    media = repository([
      {
        id: "5f1c6f53-7c6a-4d1e-9a51-2b8f5d0c9e11",
        userId: 1,
        kind: "music",
        status: "ready",
        prompt: "  Calm   piano loop ",
        conversationId: 4,
        createdAt: new Date(1),
      },
      {
        id: "0c0b7a43-1f7e-4a8e-8f3c-9d1e2a3b4c5d",
        userId: 1,
        kind: "video",
        status: "pending",
        prompt: "Unfinished",
        conversationId: 4,
        createdAt: new Date(2),
      },
    ]);
    const config = new ConfigService({
      WORKSPACE_ENCRYPTION_KEY: "a".repeat(64),
      OPENROUTER_API_KEY: "test",
    });
    service = new WorkspaceService(
      config,
      conversations as any,
      projects as any,
      records as any,
      library as any,
      repository() as any,
      media as any,
    );
  });

  it("denies metadata updates to somebody else's conversation", async () => {
    await expect(
      service.patchConversation(2, 4, { pinned: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(conversations.rows[0].pinnedAt).toBeUndefined();
  });
  it("opens a chat by its URL key only for the owner", async () => {
    const { publicId } = await service.conversationKey(1, 4);
    expect(publicId).toMatch(/^[0-9a-f-]{36}$/);
    expect(conversations.rows[0].updatedAt).toEqual(new Date(0));
    await expect(
      service.resolveConversationKey(1, publicId!),
    ).resolves.toMatchObject({ id: 4, publicId });
    await expect(
      service.resolveConversationKey(2, publicId!),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.conversationKey(2, 4)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.resolveConversationKey(1, "4")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it("pins and archives without changing message activity", async () => {
    await service.patchConversation(1, 4, { pinned: true, archived: true });
    expect(conversations.rows[0].pinnedAt).toBeInstanceOf(Date);
    expect(conversations.rows[0].archivedAt).toBeInstanceOf(Date);
    expect(conversations.rows[0].lastActivityAt).toEqual(new Date(0));
  });
  it("validates destination ownership before moving a chat", async () => {
    await expect(
      service.patchConversation(1, 4, { projectId: 88 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(conversations.rows[0].projectId).toBe(7);
  });
  it("builds fresh project memory and preset context and excludes another owner", async () => {
    await service.saveMemory(1, { content: "Use metric units", projectId: 7 });
    await service.saveMemory(2, {
      content: "Secret foreign fact",
      projectId: null,
    });
    const preset = await service.savePreset(1, {
      name: "Editor",
      instructions: "Explain with examples",
    });
    await service.applyPreset(1, 4, preset.id);
    const text = await service.getAdditionalContext(1, 4, 7);
    expect(text).toContain("Use metric units");
    expect(text).toContain("Explain with examples");
    expect(text).not.toContain("Secret foreign fact");
    const memory = records.rows.find(
      (row) => row.kind === "memory" && row.userId === 1,
    );
    await service.saveMemory(1, { enabled: false }, memory.id);
    expect(await service.getAdditionalContext(1, 4, 7)).not.toContain(
      "Use metric units",
    );
  });
  it("rejects a private preset owned by another account", async () => {
    const preset = await service.savePreset(2, {
      name: "Private",
      instructions: "Secret",
    });
    await expect(service.applyPreset(1, 4, preset.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it("preserves manual titles when a generated title finishes later", async () => {
    await service.patchConversation(1, 4, { title: "My manual title" });
    await service.completeTitle(1, 4, 0, "Generated title");
    expect(conversations.rows[0].title).toBe("My manual title");
    expect(conversations.rows[0].titleSource).toBe("manual");
  });
  it("caps title generation at exactly twenty tokens", async () => {
    const provider = jest.fn().mockResolvedValue({
      choices: [{ message: { content: "Planning a garden" } }],
    });
    (service as any).openRouter = {
      chat: { completions: { create: provider } },
    };
    await service.generateTitleText(
      "How should I plant a garden?",
      "Start with soil",
    );
    expect(provider.mock.calls[0][0].max_tokens).toBe(20);
    expect(provider.mock.calls[0][0].model).toBe("openai/gpt-4o-mini");
  });
  it("names a chat with the own model that answered in it", async () => {
    const shared = jest.fn();
    const own = {
      open: jest.fn(async () => ({
        async *write() {
          yield "Planning a ";
          yield "garden";
        },
      })),
    };
    Object.assign(service, {
      ownKeys: own,
      openRouter: { chat: { completions: { create: shared } } },
    });
    await (
      service as unknown as {
        writeTitle: (...args: unknown[]) => Promise<void>;
      }
    ).writeTitle(conversations.rows[0], [
      { content: "How?" },
      { content: "So.", model: "own/custom-1/my-model" },
    ]);
    expect(conversations.rows[0].title).toBe("Planning a garden");
    expect(own.open).toHaveBeenCalledWith(1, "own/custom-1/my-model");
    expect(shared).not.toHaveBeenCalled();
  });
  it("persists favorite state and rejects foreign folder IDs", async () => {
    await service.saveLibrary(1, { isFavorite: true }, 2);
    expect(library.rows[0].isFavorite).toBe(true);
    await expect(
      service.saveLibrary(1, { folderId: 999 }, 2),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(library.rows[0].folderId).toBeNull();
  });
  it("encrypts personal credentials and never serializes them", async () => {
    const connection = await service.saveConnection(1, {
      name: "Personal API",
      endpoint: "https://example.com/api",
      apiKey: "super-secret",
    });
    expect(JSON.stringify(connection)).not.toContain("super-secret");
    expect(JSON.stringify(records.rows)).not.toContain("super-secret");
    expect(records.rows[0].data.encryptedCredentials).toBeTruthy();
    await expect(
      service.saveConnection(1, {
        name: "Unsafe",
        endpoint: "http://127.0.0.1/internal",
      }),
    ).rejects.toThrow();
  });
  it("keeps deleted generated media out of later library indexing", async () => {
    Object.assign(library.rows[0], { type: "image", sourceMessageId: 9 });
    await service.deleteLibrary(1, 2);
    expect(await library.find()).toHaveLength(0);
    expect(library.rows[0].deletedAt).toBeInstanceOf(Date);
    expect(await service.hiddenLibrarySources(1)).toEqual([9]);
    expect(await service.hiddenLibrarySources(2)).toEqual([]);
  });
  it("indexes finished generated media once and respects deletion", async () => {
    await service.indexGeneratedMedia(1);
    await service.indexGeneratedMedia(1);
    const added = library.rows.filter((row) =>
      String(row.url).startsWith("/api/chat/media/"),
    );
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      type: "audio",
      name: "Calm piano loop",
      conversationId: 4,
      url: "/api/chat/media/5f1c6f53-7c6a-4d1e-9a51-2b8f5d0c9e11",
    });
    await service.deleteLibrary(1, added[0].id);
    await service.indexGeneratedMedia(1);
    expect(
      (await library.find()).filter((row) =>
        String(row.url).startsWith("/api/"),
      ),
    ).toHaveLength(0);
    expect(await service.hiddenLibrarySources(1)).toEqual([]);
  });
  it("indexes only the newest version of a tool file and leaves code out", async () => {
    const file = (id: string, prompt: string, at: number, extra = {}) => ({
      id,
      userId: 1,
      kind: "file",
      status: "ready",
      provider: "sandbox",
      prompt,
      conversationId: 4,
      createdAt: new Date(at),
      ...extra,
    });
    media.rows.splice(
      0,
      media.rows.length,
      file("new", "Report.pdf", 9),
      file("old", "Report.pdf", 5),
      file("code", "main.ts", 8),
      file("mine", "Local.pdf", 7, { provider: "desktop" }),
    );
    const files = () =>
      library.rows.filter(
        (row) => row.type === "document" && row.url && !row.deletedAt,
      );
    await service.indexGeneratedMedia(1);
    expect(files()).toMatchObject([
      { name: "Report.pdf", url: "/api/chat/media/new" },
    ]);
    media.rows.unshift(file("newest", "Report.pdf", 12));
    await service.indexGeneratedMedia(1);
    expect(files()).toMatchObject([
      { name: "Report.pdf", url: "/api/chat/media/newest" },
    ]);
    await service.deleteLibrary(1, files()[0].id);
    media.rows.unshift(file("later", "Report.pdf", 15));
    await service.indexGeneratedMedia(1);
    expect(files()).toEqual([]);
  });
  it("keeps one library entry per chat document and never returns a deleted one", async () => {
    const pdf = Buffer.from("%PDF-1.7 body").toString("base64");
    const input = {
      conversationId: 4,
      name: "Resume.pdf",
      type: "document",
      data: pdf,
    };
    const first = await service.saveLibrary(1, input);
    const second = await service.saveLibrary(1, input);
    expect(second.id).toBe(first.id);
    expect(second.url).not.toBe(first.url);
    const stored = () =>
      media.rows.filter((row) => row.provider === "desktop" && !row.deletedAt);
    expect(stored()).toHaveLength(1);
    expect(stored()[0].mimeType).toBe("application/pdf");
    await service.deleteLibrary(1, first.id);
    expect(stored()).toHaveLength(0);
    await expect(service.saveLibrary(1, input)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it("refuses chat documents that are foreign, code or not what they claim", async () => {
    const save = (userId: number, patch: object) =>
      service.saveLibrary(userId, {
        conversationId: 4,
        name: "Plan.md",
        type: "document",
        content: "# Plan",
        ...patch,
      });
    await expect(save(1, {})).resolves.toMatchObject({ content: "# Plan" });
    await expect(save(2, {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(save(1, { name: "main.ts" })).rejects.toThrow("Unsupported");
    await expect(
      save(1, {
        name: "Fake.pdf",
        data: Buffer.from("MZ program").toString("base64"),
      }),
    ).rejects.toThrow("Invalid document");
  });
  it("deduplicates concurrent first sends before charging or creating chats", async () => {
    expect(
      await (service as any).claimRequest(1, "request-123", {
        message: "hello",
      }),
    ).toEqual({ replay: null });
    await expect(
      (service as any).claimRequest(1, "request-123", { message: "hello" }),
    ).rejects.toThrow("already processing");
    await (service as any).completeRequest(1, "request-123", {
      conversationId: 4,
      messageId: 8,
    });
    expect(
      await (service as any).claimRequest(1, "request-123", {
        message: "hello",
      }),
    ).toEqual({ replay: { conversationId: 4, messageId: 8 } });
    await expect(
      (service as any).claimRequest(1, "request-123", { message: "different" }),
    ).rejects.toThrow("different request");
    expect(records.rows.filter((row) => row.kind === "request")).toHaveLength(
      1,
    );
  });
  it("recovers a PostgreSQL named owner-key collision on the primary before debit or generation", async () => {
    records.setDuplicateFactory(
      () =>
        new QueryFailedError(
          "INSERT",
          [],
          Object.assign(new Error("duplicate key"), {
            code: "23505",
            constraint: "UQ_workspace_owner_key",
            table: "chat_workspace_records",
          }),
        ),
    );
    const startGeneration = jest.fn(async () => undefined);
    const debit = jest.fn(async () => true);
    const controller = new ChatController(
      { processStreamingMessage: startGeneration } as any,
      { deductCredits: debit } as any,
      {} as any,
      { getModelConfig: () => ({ cost: 1, type: ModelType.TEXT }) } as any,
      new ConfigService(),
      service,
    );
    const makeReply = () => ({
      raw: { setHeader: jest.fn(), write: jest.fn(), end: jest.fn() },
    });
    const input = {
      clientRequestId: "pg-duplicate-01",
      message: "synthetic",
      model: "fixture",
    };
    const owner = { user: { id: 1 } };
    await controller.streamMessage(input, owner, makeReply() as any);
    const replicaRead = jest.spyOn(records, "findOne").mockResolvedValue(null);
    await expect(
      controller.streamMessage(input, owner, makeReply() as any),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(replicaRead).not.toHaveBeenCalled();
    expect(records.primaryRead).toHaveBeenCalledWith({
      where: {
        userId: 1,
        kind: "request",
        recordKey: input.clientRequestId,
      },
    });
    expect(records.manager.connection.createQueryRunner).toHaveBeenCalledWith(
      "master",
    );

    replicaRead.mockRestore();
    await service.completeRequest(1, input.clientRequestId, {
      botReply: "inert answer",
      conversationId: 4,
      messageId: 8,
      creditsLeft: 12,
    });
    const replay = makeReply();
    await controller.streamMessage(input, owner, replay as any);
    expect(replay.raw.write.mock.calls.join(" ")).toContain(
      '"token":"inert answer"',
    );
    expect(replay.raw.end).toHaveBeenCalledTimes(1);
    expect(debit).toHaveBeenCalledTimes(1);
    expect(startGeneration).toHaveBeenCalledTimes(1);
    expect(records.release).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      code: "23505",
      table: "chat_workspace_records",
      constraint: "PK_workspace",
    },
    {
      code: "23505",
      table: "other_table",
      constraint: "UQ_workspace_owner_key",
    },
    {
      code: "ER_DUP_ENTRY",
      sqlMessage: "Duplicate entry '1' for key 'PRIMARY'",
    },
    {
      code: "23503",
      table: "chat_workspace_records",
      constraint: "UQ_workspace_owner_key",
    },
  ])(
    "does not swallow unrelated driver constraint errors %j",
    async (fields) => {
      const fault = new QueryFailedError(
        "INSERT",
        [],
        Object.assign(new Error("synthetic"), fields),
      );
      jest.spyOn(records, "insert").mockRejectedValueOnce(fault);
      await expect(
        service.claimRequest(1, "not-owner-index", { message: "fixture" }),
      ).rejects.toBe(fault);
      expect(
        records.manager.connection.createQueryRunner,
      ).not.toHaveBeenCalled();
    },
  );

  it("does not replay if the matching owner slot vanished from the primary", async () => {
    const fault = new QueryFailedError(
      "INSERT",
      [],
      Object.assign(new Error("synthetic"), {
        code: "23505",
        constraint: "UQ_workspace_owner_key",
        table: "chat_workspace_records",
      }),
    );
    jest.spyOn(records, "insert").mockRejectedValueOnce(fault);
    await expect(
      service.claimRequest(1, "missing-primary", { message: "fixture" }),
    ).rejects.toBe(fault);
    expect(records.primaryRead).toHaveBeenCalledWith({
      where: {
        userId: 1,
        kind: "request",
        recordKey: "missing-primary",
      },
    });
    expect(records.release).toHaveBeenCalledTimes(1);
  });

  it("does not replay a row whose owner or raw key differs from the locked duplicate lookup", async () => {
    const input = { message: "fixture" };
    await service.claimRequest(1, "specific-key", input);
    await service.completeRequest(1, "specific-key", {
      conversationId: 4,
      messageId: 8,
    });
    const own = records.rows[0];
    records.primaryRead.mockResolvedValueOnce({ ...own, userId: 2 });
    await expect(
      service.claimRequest(1, "specific-key", input),
    ).rejects.toHaveProperty("code", "ER_DUP_ENTRY");
    records.primaryRead.mockResolvedValueOnce({
      ...own,
      recordKey: "SPECIFIC-KEY",
    });
    await expect(
      service.claimRequest(1, "specific-key", input),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(records.release).toHaveBeenCalledTimes(2);
  });

  it("blocks a duplicate of a malformed completed slot rather than returning an empty replay", async () => {
    await service.claimRequest(1, "missing-result", { message: "fixture" });
    await service.completeRequest(1, "missing-result", undefined as any);
    await expect(
      service.claimRequest(1, "missing-result", { message: "fixture" }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("does not requeue a failed or manual title on repeated refresh requests", async () => {
    conversations.rows[0].titleStatus = "failed";
    expect(await service.queueTitle(1, 4)).toMatchObject({
      titleStatus: "failed",
    });
    await service.patchConversation(1, 4, { title: "Manual" });
    expect(await service.queueTitle(1, 4)).toMatchObject({
      titleStatus: "complete",
    });
  });
  it("persists a request's owned conversation so interrupted clients can reconnect", async () => {
    await service.claimRequest(1, "recover-123", { message: "hello" });
    await expect(
      service.linkRequest(2, "recover-123", 4),
    ).rejects.toBeInstanceOf(NotFoundException);
    await service.linkRequest(1, "recover-123", 4);
    try {
      await service.claimRequest(1, "recover-123", { message: "hello" });
      throw new Error("Expected a processing conflict");
    } catch (error) {
      expect(
        (error as { getResponse: () => unknown }).getResponse(),
      ).toMatchObject({ conversationId: 4 });
    }
  });
  it("keeps personal memories out of isolated project conversations", async () => {
    await service.saveMemory(1, {
      content: "Personal preference",
      projectId: null,
    });
    await service.saveMemory(1, { content: "Project decision", projectId: 7 });
    const text = await service.getAdditionalContext(1, 4, 7);
    expect(text).toContain("Project decision");
    expect(text).not.toContain("Personal preference");
  });
  it("keeps the applied skill version when its template is edited", async () => {
    const preset = await service.savePreset(1, {
      name: "Editor",
      instructions: "Original instructions",
    });
    await service.applyPreset(1, 4, preset.id);
    await service.savePreset(
      1,
      { name: "Editor", instructions: "Changed instructions" },
      preset.id,
    );
    const text = await service.getAdditionalContext(1, 4, 7);
    expect(text).toContain("Original instructions");
    expect(text).not.toContain("Changed instructions");
  });
  it("rejects verbose generated titles even with the twenty-token provider budget", async () => {
    (service as any).openRouter = {
      chat: {
        completions: {
          create: jest.fn().mockResolvedValue({
            choices: [
              {
                message: {
                  content: "This title has far too many words for the sidebar",
                },
              },
            ],
          }),
        },
      },
    };
    await expect(
      service.generateTitleText("Question", "Answer"),
    ).rejects.toThrow();
  });
  it("keeps project state apart from the project and tells the model the repository", async () => {
    await service.saveProjectState(1, 7, {
      archived: true,
      repository: "https://github.com/acme/site.git",
    });
    await service.saveProjectState(1, 7, { unread: true });
    const [own] = await service.listProjects(1);
    expect(own).toMatchObject({
      unread: true,
      muted: false,
      repository: "acme/site",
    });
    expect(own.archivedAt).toEqual(expect.any(String));
    expect(await service.getAdditionalContext(1, 4, 7)).toContain(
      "Project GitHub repository: acme/site.",
    );
    await expect(
      service.validateProjectInput(1, { repository: "https://evil.test/a/b" }),
    ).rejects.toThrow("GitHub");
  });
  it("pins items per owner and refuses unknown kinds", async () => {
    await service.savePin(1, { kind: "plugin", id: "github", pinned: true });
    await service.savePin(1, { kind: "plugin", id: "github", pinned: true });
    expect((await service.listPins(1)).plugin).toEqual(["github"]);
    expect((await service.listPins(2)).plugin).toEqual([]);
    await service.savePin(1, { kind: "plugin", id: "github", pinned: false });
    expect((await service.listPins(1)).plugin).toEqual([]);
    await expect(
      service.savePin(1, { kind: "admin", id: "1", pinned: true }),
    ).rejects.toThrow("Invalid pin kind");
  });
  it("adds only the owner's library documents to a project", async () => {
    library.rows.push(
      { id: 70, userId: 1, type: "document", name: "Plan", content: "Привет" },
      { id: 71, userId: 2, type: "document", name: "Foreign", content: "x" },
    );
    const [file] = await service.projectLibraryFiles(1, [70]);
    expect(file.name).toBe("Plan.txt");
    expect(Buffer.from(file.data, "base64").toString()).toBe("Привет");
    await expect(service.projectLibraryFiles(1, [71])).rejects.toThrow(
      "Only library documents",
    );
  });
  it("serves a stored project file only to its owner", async () => {
    projects.rows[0].files = [
      {
        id: "file-1",
        name: "brief.txt",
        mime_type: "text/plain",
        data: "dGVzdA==",
        extracted_text: "test",
      },
    ];
    await expect(
      (service as any).getProjectFile(2, 7, "file-1"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await (service as any).getProjectFile(1, 7, "file-1")).toMatchObject(
      { name: "brief.txt", extracted_text: "test" },
    );
  });
});
