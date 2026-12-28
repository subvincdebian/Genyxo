import { ChatService } from "./chat.service";
import { ModelType } from "./pricing.service";
import type { OwnModel } from "./own-keys/own-model";
import { IntegrationToolsService } from "../integrations/integration-tools.service";
import { findPlugin } from "../integrations/catalog";
import { memoryRepository } from "../integrations/memory-repository.test-spec";

async function* stream(chunks: unknown[]) {
  for (const chunk of chunks) yield chunk;
}
const gemini = (parts: unknown[]) => ({
  candidates: [{ content: { role: "model", parts } }],
});

function setup() {
  const providerCalls: string[] = [];
  const integrations = {
    connectedPlugins: jest.fn(async () =>
      ["github", "gmail"].map((id, index) => ({
        plugin: findPlugin(id)!,
        policy: "ask",
        connectionId: index + 1,
      })),
    ),
    context: jest.fn(async () => ({
      token: "t",
      metadata: {},
      credentials: {},
      fetch: async (url: string) => {
        providerCalls.push(url);
        return {
          total_count: 1,
          items: [
            {
              number: 12,
              title: "Add plugins",
              state: "open",
              user: { login: "octo" },
              html_url: "https://github.com/o/r/pull/12",
            },
          ],
        };
      },
    })),
  };
  const actions = memoryRepository<any>();
  const tools = new IntegrationToolsService(
    integrations as any,
    actions as any,
    memoryRepository<any>() as any,
  );
  const users = {
    logTransaction: jest.fn(),
    getBalance: jest.fn(async () => 90),
    addCredits: jest.fn(),
    refundCredits: jest.fn(),
  };
  const pricing = { getModelConfig: () => ({ type: ModelType.TEXT }) };
  const config = { get: () => "key" };
  const service = new ChatService(
    config as any,
    {} as any,
    pricing as any,
    users as any,
    {} as any,
    {} as any,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    tools,
  );
  const saved: any[] = [];
  Object.assign(service as any, {
    normalizeAttachedFiles: async () => [],
    getOrCreateConversation: async () => ({ id: 5, title: "Chat" }),
    saveMessage: jest.fn(
      async (
        _conversation: any,
        content: string,
        sender: string,
        _model: string,
        _user: number,
        _req: any,
        _files: any,
        activity?: string[],
      ) => {
        saved.push({ content, sender, activity });
        return { id: saved.length };
      },
    ),
    prepareConversationContext: async () => ({
      messages: [{ id: 1, sender: "user", content: "list my open PRs" }],
      summary: "",
      projectSources: [],
    }),
    buildSystemInstruction: async () => "system",
    writeStreamChunk: async (res: any, data: string) => {
      res.write(data);
      return true;
    },
  });
  const events: any[] = [];
  const res = {
    write: jest.fn((data: string) =>
      events.push(JSON.parse(data.replace(/^data: /, ""))),
    ),
    end: jest.fn(),
    on: jest.fn(),
  };
  return { service, res, events, saved, actions, providerCalls, users };
}

describe("ChatService with a person's own API key", () => {
  const ownModel = (open: jest.Mock) =>
    ({
      info: { vision: true, tools: true, maxOutput: 100, contextTokens: 1000 },
      remoteId: "gpt-6-sol",
      gemini: null,
      open,
    }) as unknown as OwnModel;
  const run = (service: ChatService, res: unknown, own: OwnModel) =>
    service.processStreamingMessage(
      1,
      "hello",
      "own/openai/gpt-6-sol",
      undefined,
      0,
      [],
      res as never,
      undefined,
      undefined,
      undefined,
      { own },
    );

  it("answers through that key and spends no credits", async () => {
    const { service, res, saved, users } = setup();
    const open = jest.fn(async () =>
      stream([{ choices: [{ delta: { content: "Hi there" } }] }]),
    );
    await run(service, res, ownModel(open));
    expect(open).toHaveBeenCalledTimes(1);
    expect(saved.at(-1)).toMatchObject({ content: "Hi there", sender: "bot" });
    expect(users.logTransaction).toHaveBeenCalledWith(
      1,
      -0,
      expect.anything(),
      "AI: own/openai/gpt-6-sol",
    );
  });

  it("summarizes a long chat with that model only", async () => {
    const { service } = setup();
    const shared = jest.fn();
    Object.assign(service, { completeText: shared });
    const older = [{ id: 1, sender: "user", content: "Plan a trip" }];
    const summarize = (own: unknown) =>
      (
        service as unknown as {
          summarizeTurns: (...args: unknown[]) => Promise<string>;
        }
      ).summarizeTurns(1, "", older, own);
    const text = "The person is planning a long trip to Lviv in May.";
    const own = {
      info: { contextTokens: 1000 },
      write: () => stream([text]),
    };
    await expect(summarize(own)).resolves.toBe(text);
    const failing = {
      ...own,
      write: () => {
        throw new Error("down");
      },
    };
    await expect(summarize(failing)).resolves.toBe("");
    await expect(summarize(null)).resolves.toBe("");
    expect(shared).not.toHaveBeenCalled();
  });

  it("shows a safe error and never moves to a Genyxo model", async () => {
    const { service, res, events, saved } = setup();
    Object.assign(service, { rollbackFailedTurn: async () => ({}) });
    const shared = jest.fn();
    Object.assign(service, {
      chatClient: shared,
      googleAI: { getGenerativeModel: shared },
    });
    const open = jest.fn().mockRejectedValue(
      Object.assign(new Error("Incorrect API key provided: sk-secret"), {
        status: 401,
      }),
    );
    await run(service, res, ownModel(open));
    expect(open).toHaveBeenCalledTimes(1);
    expect(shared).not.toHaveBeenCalled();
    expect(saved.some(({ sender }) => sender === "bot")).toBe(false);
    expect(JSON.stringify(events)).not.toContain("sk-secret");
    expect(events.at(-1).error).toContain("did not accept your API key");
  });
});

describe("ChatService plugin tools", () => {
  it("offers switched-on skills and lets the model open one", async () => {
    const { service, res, events } = setup();
    const skill = {
      id: "anthropics/skills/pdf",
      name: "pdf",
      description: "Work with PDF files",
      enabled: true,
    };
    const skills = {
      active: jest.fn(async () => [skill]),
      open: jest.fn(async () => ({
        skill,
        files: [{ path: "SKILL.md", contents: "Read every page" }],
      })),
    };
    const generateContentStream = jest
      .fn()
      .mockResolvedValueOnce({
        stream: stream([
          gemini([
            {
              functionCall: {
                name: "genyxo_open_skill",
                args: { skill: "pdf" },
              },
            },
          ]),
        ]),
      })
      .mockResolvedValueOnce({ stream: stream([gemini([{ text: "Done" }])]) });
    const getGenerativeModel = jest.fn(() => ({ generateContentStream }));
    Object.assign(service as any, {
      skills,
      googleAI: { getGenerativeModel },
    });
    await service.processStreamingMessage(
      9,
      "read this pdf",
      "google/gemini-3.5-flash-lite",
      undefined,
      1,
      [],
      res as any,
    );
    const [[options]] = getGenerativeModel.mock.calls as any;
    expect(options.systemInstruction).toContain("- pdf: Work with PDF files");
    expect(JSON.stringify(options.tools)).toContain("genyxo_open_skill");
    expect(skills.open).toHaveBeenCalledWith(9, skill.id);
    expect(JSON.stringify(generateContentStream.mock.calls[1])).toContain(
      "Read every page",
    );
    expect(JSON.stringify(events)).toContain("Using skill pdf");
  });

  it("turns a written file into a card and a live preview, not chat text", async () => {
    const { service, res, events, saved } = setup();
    const card = {
      id: "5f1c6f53-7c6a-4d1e-9a51-2b8f5d0c9e11",
      kind: "doc",
      title: "Lab",
      revision: 1,
      whole: true,
    };
    const artifacts = {
      open: jest.fn(async () => []),
      fromAgent: jest.fn(async () => card),
    };
    const getGenerativeModel = jest.fn(() => ({
      generateContentStream: jest.fn(async () => ({
        stream: stream([
          gemini([{ text: "Готово. <genyxo-" }]),
          gemini([{ text: 'file kind="doc" title="Lab"># Мета\n' }]),
          gemini([{ text: "Текст</genyxo" }]),
          gemini([{ text: "-file>" }]),
        ]),
      })),
    }));
    Object.assign(service as any, {
      artifacts,
      googleAI: { getGenerativeModel },
    });
    await service.processStreamingMessage(
      9,
      "напиши лабораторну роботу мені",
      "google/gemini-3.5-flash-lite",
      undefined,
      1,
      [],
      res as any,
    );
    const [[options]] = getGenerativeModel.mock.calls as any;
    expect(options.systemInstruction).toContain("<genyxo-file");
    expect(options.systemInstruction).toContain("title page");
    expect(artifacts.fromAgent).toHaveBeenCalledWith(
      9,
      5,
      { action: "create", kind: "doc", title: "Lab" },
      "# Мета\nТекст",
      true,
    );
    const answer = saved.find((row) => row.sender === "bot").content;
    expect(answer).toContain("Готово.");
    expect(answer).toContain("```genyxo-file\n");
    expect(answer).not.toContain("Текст");
    const files = events.flatMap((event) =>
      event.status === "file" ? [event.file] : [],
    );
    expect(files[0]).toMatchObject({ phase: "start", action: "create" });
    expect(files.at(-1)).toEqual({ phase: "done", card });
  });

  it("saves a long plain answer as a file when a file was asked for", async () => {
    const { service, res, saved } = setup();
    const artifacts = {
      open: jest.fn(async () => []),
      fromAgent: jest.fn(async () => null),
    };
    const text = `# Звіт\n\n${"Речення звіту. ".repeat(80)}`;
    Object.assign(service as any, {
      artifacts,
      googleAI: {
        getGenerativeModel: () => ({
          generateContentStream: async () => ({
            stream: stream([gemini([{ text }])]),
          }),
        }),
      },
    });
    await service.processStreamingMessage(
      9,
      "зроби мені звіт у pdf",
      "google/gemini-3.5-flash-lite",
      undefined,
      1,
      [],
      res as any,
    );
    expect(artifacts.fromAgent).toHaveBeenCalledTimes(1);
    expect(saved.at(-1).content).toContain("Речення звіту.");
  });

  it("runs a Gemini function call, streams its activity and answers with the result", async () => {
    const { service, res, events, saved, providerCalls } = setup();
    const generateContentStream = jest
      .fn()
      .mockResolvedValueOnce({
        stream: stream([
          gemini([
            {
              functionCall: { name: "github_list_pull_requests", args: {} },
              thoughtSignature: "sig-1",
            },
          ]),
        ]),
      })
      .mockResolvedValueOnce({
        stream: stream([
          gemini([{ text: "You have one open PR: " }]),
          gemini([{ text: "#12 Add plugins." }]),
        ]),
      });
    const getGenerativeModel = jest.fn(() => ({ generateContentStream }));
    (service as any).googleAI = { getGenerativeModel };

    await service.processStreamingMessage(
      9,
      "list my open PRs",
      "google/gemini-3.5-flash-lite",
      undefined,
      1,
      [],
      res as any,
    );

    const modelOptions = (getGenerativeModel.mock.calls[0] as any[])[0];
    expect(
      modelOptions.tools[0].functionDeclarations.map((item: any) => item.name),
    ).toContain("github_list_pull_requests");
    expect(modelOptions.systemInstruction).toContain(
      "Connected plugins: GitHub, Gmail",
    );
    expect(providerCalls).toEqual(["https://api.github.com/search/issues"]);
    // The function call goes back with its thought signature, followed by the result.
    const followUp = generateContentStream.mock.calls[1][0].contents;
    expect(followUp.at(-2)).toEqual({
      role: "model",
      parts: [
        {
          functionCall: { name: "github_list_pull_requests", args: {} },
          thoughtSignature: "sig-1",
        },
      ],
    });
    expect(
      followUp.at(-1).parts[0].functionResponse.response.result.items[0],
    ).toMatchObject({ number: 12 });
    expect(events).toContainEqual({
      status: "activity",
      step: "GitHub · Listing pull requests",
      at: expect.any(Number),
    });
    // The timeline of the turn arrives before "done" and is saved with the reply.
    const reasoning = events.find((event) => event.status === "reasoning")
      ?.reasoning as {
      steps: { title: string; ms: number }[];
      totalMs: number;
    };
    expect(reasoning.steps.map((step) => step.title)).toEqual(
      expect.arrayContaining([
        "GitHub · Listing pull requests",
        "Writing the answer",
      ]),
    );
    expect(reasoning.totalMs).toBeGreaterThanOrEqual(
      reasoning.steps.at(-1)!.ms,
    );
    expect(events.findIndex((event) => event.status === "reasoning")).toBe(
      events.findIndex((event) => event.status === "done") - 1,
    );
    expect(saved.at(-1)).toMatchObject({
      sender: "bot",
      content: "You have one open PR: #12 Add plugins.",
    });
    expect(saved.at(-1).activity).toContain("GitHub · Listing pull requests");
    expect(events.at(-1)).toMatchObject({ status: "done" });
  });

  it("shows a confirmation card instead of sending email", async () => {
    const { service, res, events, saved, actions, providerCalls } = setup();
    const generateContentStream = jest
      .fn()
      .mockResolvedValueOnce({
        stream: stream([
          gemini([
            {
              functionCall: {
                name: "gmail_create_draft",
                args: {
                  to: "anna@example.com",
                  subject: "Plan",
                  body: "Hi Anna",
                },
              },
            },
          ]),
        ]),
      })
      .mockResolvedValueOnce({
        stream: stream([gemini([{ text: "Review the draft and confirm." }])]),
      });
    (service as any).googleAI = {
      getGenerativeModel: () => ({ generateContentStream }),
    };

    await service.processStreamingMessage(
      9,
      "draft an email to Anna",
      "google/gemini-3.5-flash-lite",
      undefined,
      1,
      [],
      res as any,
    );

    expect(providerCalls).toEqual([]);
    expect(actions.rows[0]).toMatchObject({
      status: "pending",
      tool: "gmail_create_draft",
      messageId: saved.length,
    });
    const reply = saved.at(-1).content as string;
    expect(reply).toContain("```genyxo-action");
    expect(reply).toContain("anna@example.com");
    expect(reply.trim().endsWith("Review the draft and confirm.")).toBe(true);
    expect(events.some((event) => event.token?.includes("genyxo-action"))).toBe(
      true,
    );
    const response =
      generateContentStream.mock.calls[1][0].contents.at(-1).parts[0]
        .functionResponse.response;
    expect(response).toMatchObject({ status: "awaiting_user_confirmation" });
  });

  it("runs OpenAI-style tool calls streamed by OpenRouter", async () => {
    const { service, res, saved, providerCalls } = setup();
    const chunk = (delta: unknown) => ({ choices: [{ delta }] });
    const create = jest
      .fn()
      .mockResolvedValueOnce(
        stream([
          chunk({
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                function: { name: "github_list_pull_requests", arguments: "" },
              },
            ],
          }),
          chunk({
            tool_calls: [{ index: 0, function: { arguments: '{"state":' } }],
          }),
          chunk({
            tool_calls: [{ index: 0, function: { arguments: '"open"}' } }],
          }),
        ]),
      )
      .mockResolvedValueOnce(stream([chunk({ content: "One open PR." })]));
    (service as any).openRouter = { chat: { completions: { create } } };

    await service.processStreamingMessage(
      9,
      "list my PRs",
      "openai/gpt-5-mini",
      undefined,
      1,
      [],
      res as any,
    );

    expect(
      create.mock.calls[0][0].tools.map((tool: any) => tool.function.name),
    ).toContain("gmail_send");
    expect(providerCalls).toHaveLength(1);
    const messages = create.mock.calls[1][0].messages;
    expect(messages.at(-2)).toMatchObject({
      role: "assistant",
      tool_calls: [
        {
          id: "call_1",
          function: {
            name: "github_list_pull_requests",
            arguments: '{"state":"open"}',
          },
        },
      ],
    });
    expect(messages.at(-1)).toMatchObject({
      role: "tool",
      tool_call_id: "call_1",
    });
    expect(saved.at(-1).content).toBe("One open PR.");
  });

  it("answers without plugins when the OpenRouter model has no tool support", async () => {
    const { service, res, saved } = setup();
    const create = jest
      .fn()
      .mockRejectedValueOnce(
        new Error("404 No endpoints found that support tool use"),
      )
      .mockResolvedValueOnce(
        stream([{ choices: [{ delta: { content: "Plain answer" } }] }]),
      );
    (service as any).openRouter = { chat: { completions: { create } } };
    await service.processStreamingMessage(
      9,
      "hi",
      "some/model",
      undefined,
      1,
      [],
      res as any,
    );
    expect(create.mock.calls[1][0].tools).toBeUndefined();
    expect(saved.at(-1).content).toBe("Plain answer");
  });
});

describe("ChatService background replies", () => {
  it("keeps generating and saves the answer after the browser leaves", async () => {
    const { service, res, saved } = setup();
    // The browser is gone: no token reaches it any more.
    (service as any).writeStreamChunk = async () => false;
    const generateContentStream = jest.fn().mockResolvedValueOnce({
      stream: stream([
        gemini([{ text: "Part one, " }]),
        gemini([{ text: "part two." }]),
      ]),
    });
    (service as any).googleAI = {
      getGenerativeModel: jest.fn(() => ({ generateContentStream })),
    };

    const running = service.processStreamingMessage(
      9,
      "write a long answer",
      "google/gemini-3.5-flash-lite",
      undefined,
      1,
      [],
      res as any,
    );
    await running;

    expect(saved.at(-1)).toEqual(
      expect.objectContaining({
        sender: "bot",
        content: "Part one, part two.",
      }),
    );
    expect(service.generatingConversations(9)).toEqual([]);
  });
});
