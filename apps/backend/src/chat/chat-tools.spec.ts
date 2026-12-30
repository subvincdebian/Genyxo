import { GoogleGenerativeAIAbortError } from "@google/generative-ai";
import { dropOldPages } from "./agent/agent-tools";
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
    buildSystemInstruction: () => "system",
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

describe("ChatService Auto answers", () => {
  const ask = async (answers: (Error | string)[], route?: object) => {
    const { service, res, events, saved } = setup();
    const asked: string[] = [];
    Object.assign(service, {
      rollbackFailedTurn: async () => ({}),
      googleAI: {
        getGenerativeModel: ({ model }: { model: string }) => ({
          generateContentStream: async () => {
            asked.push(model);
            const answer = answers.shift();
            if (answer instanceof Error) throw answer;
            return { stream: stream([gemini([{ text: answer }])]) };
          },
        }),
      },
      chatClient: (model: string) => ({
        id: model,
        client: {
          chat: {
            completions: {
              create: async () => {
                asked.push(model);
                const answer = answers.shift();
                if (answer instanceof Error) throw answer;
                return stream([{ choices: [{ delta: { content: answer } }] }]);
              },
            },
          },
        },
      }),
    });
    await service.processStreamingMessage(
      9,
      "What colour is the sky?",
      "google/gemini-3.5-flash-lite",
      undefined,
      0,
      [],
      res as any,
      undefined,
      null,
      undefined,
      { route } as any,
    );
    const reply = saved.find(({ sender }) => sender === "bot")?.content;
    return { asked, events, reply };
  };
  const rejected = () =>
    Object.assign(new Error("Invalid argument"), { status: 400 });

  it("asks a model that rejects thoughts again without them", async () => {
    const { asked, events, reply } = await ask([rejected(), "Blue"]);
    expect(asked).toEqual(["gemini-3.5-flash-lite", "gemini-3.5-flash-lite"]);
    expect(reply).toBe("Blue");
    expect(events.some((event) => "error" in event)).toBe(false);
  });

  it("asks one model after another until one answers", async () => {
    const { asked, events, reply } = await ask([
      rejected(),
      rejected(),
      new Error("nobody expected this"),
      Object.assign(new Error("quota"), { status: 429 }),
      ...Array.from({ length: 8 }, () => new Error("busy")),
      "Blue",
    ]);
    expect(asked).toHaveLength(13);
    expect(reply).toBe("Blue");
    expect(events.some((event) => "error" in event)).toBe(false);
    expect(
      events
        .map((event) => event.step)
        .filter((step) => /did not answer/.test(step))[0],
    ).toBe("Gemini 3.5 Flash-Lite did not answer, asking Gemini 3.8 Flash");
  });

  it("asks a second model when the first stays silent and keeps the faster one", async () => {
    jest.useFakeTimers();
    try {
      const { service, res, events, saved } = setup();
      const asked: string[] = [];
      const stopped: string[] = [];
      const slow = async (signal: AbortSignal) =>
        new Promise<never>((_resolve, reject) =>
          signal.addEventListener("abort", () => {
            stopped.push("gemini-3-flash-preview");
            reject(new Error("aborted"));
          }),
        );
      Object.assign(service, {
        rollbackFailedTurn: async () => ({}),
        googleAI: {
          getGenerativeModel: ({ model }: { model: string }) => ({
            generateContentStream: async (
              _request: unknown,
              { signal }: { signal: AbortSignal },
            ) => {
              asked.push(model);
              return model === "gemini-3-flash-preview"
                ? slow(signal)
                : { stream: stream([gemini([{ text: "Blue" }])]) };
            },
          }),
        },
      });
      const turn = service.processStreamingMessage(
        9,
        "What colour is the sky?",
        "google/gemini-3-flash-preview",
        undefined,
        0,
        [],
        res as any,
        undefined,
        null,
        undefined,
        { route: { preference: "balanced", level: "medium" } } as any,
      );
      await jest.advanceTimersByTimeAsync(4_900);
      expect(asked).toEqual(["gemini-3-flash-preview"]);
      await jest.advanceTimersByTimeAsync(200);
      await turn;
      expect(asked).toEqual(["gemini-3-flash-preview", "gemini-3.6-flash"]);
      expect(stopped).toEqual(["gemini-3-flash-preview"]);
      const answers = saved.filter(({ sender }) => sender === "bot");
      expect(answers).toHaveLength(1);
      expect(answers[0].content).toBe("Blue");
      expect(
        events.filter((event) => event.status === "route").at(-1).route.model,
      ).toBe("google/gemini-3.6-flash");
      expect(events.some((event) => "error" in event)).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("continues an answer that was cut at the length limit", async () => {
    const { service, res, saved } = setup();
    const sent: any[] = [];
    const parts = ["The first half", " and the rest"];
    Object.assign(service, {
      googleAI: {
        getGenerativeModel: () => ({
          generateContentStream: async ({ contents }: any) => {
            sent.push(structuredClone(contents));
            const [chunk] = [gemini([{ text: parts[sent.length - 1] }])] as any;
            if (sent.length === 1)
              chunk.candidates[0].finishReason = "MAX_TOKENS";
            return { stream: stream([chunk]) };
          },
        }),
      },
    });
    await service.processStreamingMessage(
      9,
      "Tell me everything",
      "google/gemini-3.5-flash-lite",
      undefined,
      0,
      [],
      res as any,
    );
    expect(sent).toHaveLength(2);
    expect(sent[1].at(-1).parts[0].text).toContain("Continue exactly");
    expect(saved.find(({ sender }) => sender === "bot")?.content).toBe(
      "The first half and the rest",
    );
  });

  it("accepts a one-digit answer from the first model", async () => {
    const { asked, reply } = await ask(["4", "5"], {});
    expect(asked).toHaveLength(1);
    expect(reply).toBe("4");
  });
});

describe("ChatService stopped answers", () => {
  const ask = async (chunks: unknown[], stop: boolean) => {
    const { service, res, events, saved, users } = setup();
    const { end } = res;
    const rollback = jest.fn(async () => ({ conversationId: null }));
    Object.assign(service, {
      rollbackFailedTurn: rollback,
      googleAI: {
        getGenerativeModel: () => ({
          generateContentStream: async () => ({
            stream: (async function* () {
              yield* chunks;
              if (stop) service.stopGeneration(9, { clientRequestId: "req-1" });
              throw new GoogleGenerativeAIAbortError("Request aborted");
            })(),
          }),
        }),
      },
    });
    await service.processStreamingMessage(
      9,
      "list cities",
      "google/gemini-3.5-flash-lite",
      undefined,
      2,
      [],
      res as any,
      undefined,
      null,
      "req-1",
    );
    return { end, events, saved, users, rollback };
  };

  it.each([
    ["before the first word", []],
    ["in the middle of the answer", [gemini([{ text: "1. Tokyo" }])]],
  ])("keeps the question when stopped %s", async (_when, chunks) => {
    const { end, events, saved, users, rollback } = await ask(chunks, true);
    expect(rollback).not.toHaveBeenCalled();
    expect(saved.map(({ sender }) => sender)).toEqual(["user"]);
    expect(events.some((event) => "error" in event)).toBe(false);
    expect(users.refundCredits).toHaveBeenCalledTimes(1);
    expect(users.refundCredits).toHaveBeenCalledWith(9, 2, expect.any(String));
    expect(end).toHaveBeenCalled();
  });

  it("still undoes the turn when the provider breaks off by itself", async () => {
    const { events, rollback } = await ask([gemini([{ text: "1." }])], false);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toMatchObject({ conversationId: null });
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

  it("sends an easy question light and connects more tools when asked", async () => {
    const { service, res, saved } = setup();
    delete (service as any).buildSystemInstruction;
    const requests: { system: string; tools: string[]; contents: any[] }[] = [];
    const replies = [
      [
        {
          functionCall: {
            name: "genyxo_more_tools",
            args: { groups: ["plugins"] },
          },
        },
      ],
      [{ text: "Done" }],
    ];
    Object.assign(service, {
      googleAI: {
        getGenerativeModel: (options: any) => ({
          generateContentStream: async ({ contents }: any) => {
            requests.push({
              system: options.systemInstruction,
              tools: options.tools[0].functionDeclarations.map(
                ({ name }: { name: string }) => name,
              ),
              contents: structuredClone(contents),
            });
            return {
              stream: stream([gemini(replies[requests.length - 1])]),
            };
          },
        }),
      },
    });
    await service.processStreamingMessage(
      9,
      "What colour is the sky?",
      "google/gemini-3.5-flash-lite",
      undefined,
      0,
      [],
      res as any,
    );
    const [first, second] = requests;
    expect(first.tools).toEqual(["genyxo_more_tools"]);
    expect(first.system.length).toBeLessThan(2_400);
    expect(first.system).not.toMatch(/Now it is/);
    expect(first.contents.at(-1).parts.at(-1).text).toContain("Now it is");
    expect(second.system).toBe(first.system);
    expect(second.tools).toContain("github_list_pull_requests");
    expect(
      second.contents.at(-1).parts[0].functionResponse.response.connected,
    ).toEqual(["plugins"]);
    expect(saved.at(-1).content).toBe("Done");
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

describe("ChatService plan first", () => {
  const PLAN = '```genyxo-plan\n{"steps":["Structure","Pages"]}\n```';
  const ask = async (
    text: string,
    reply: string,
    before: { sender: string; content: string }[] = [],
  ) => {
    const { service, res, saved, users } = setup();
    const requests: any[] = [];
    const system = jest.fn(() => "system");
    Object.assign(service, {
      buildSystemInstruction: system,
      prepareConversationContext: async () => ({
        messages: [...before, { sender: "user", content: text }].map(
          (message, index, list) => ({
            ...message,
            id: index === list.length - 1 ? 1 : index + 10,
          }),
        ),
        summary: "",
        projectSources: [],
      }),
      googleAI: {
        getGenerativeModel: (options: any) => ({
          generateContentStream: async () => {
            requests.push(options);
            return { stream: stream([gemini([{ text: reply }])]) };
          },
        }),
      },
    });
    await service.processStreamingMessage(
      9,
      text,
      "google/gemini-3.5-flash-lite",
      undefined,
      5,
      [],
      res as any,
    );
    const kind = (system.mock.calls[0] as unknown[])[2];
    return { requests, kind, saved, users };
  };

  it("asks for a plan without tools and charges only what it used", async () => {
    const { requests, kind, saved, users } = await ask(
      "Build a website for a cafe",
      `A site.\n\n${PLAN}`,
    );
    expect(kind).toBe("plan");
    expect(requests[0].tools).toBeUndefined();
    expect(saved.at(-1).content).toContain("```genyxo-plan");
    expect(users.refundCredits).toHaveBeenCalledWith(9, 4, expect.any(String));
    expect(users.logTransaction).toHaveBeenCalledWith(
      9,
      -1,
      expect.anything(),
      expect.any(String),
    );
  });

  it("follows the plan once the user agrees", async () => {
    const { requests, kind, users } = await ask(
      "Start working by the plan.",
      "Done",
      [
        { sender: "user", content: "Build a website for a cafe" },
        { sender: "bot", content: PLAN },
      ],
    );
    expect(kind).toBe("chat");
    const sent = JSON.stringify(requests[0]);
    expect(sent).toContain("1. Structure");
    expect(sent).toContain("2. Pages");
    expect(users.refundCredits).not.toHaveBeenCalled();
  });

  it("answers small requests at once", async () => {
    const { kind } = await ask("list cities", "Tokyo");
    expect(kind).toBe("chat");
  });

  it("keeps a whole answer when the model skips the plan", async () => {
    const { users, saved } = await ask("Build a website for a cafe", "<html>");
    expect(saved.at(-1).content).toBe("<html>");
    expect(users.refundCredits).not.toHaveBeenCalled();
  });

  it("shows a plan card only where a plan was asked for", async () => {
    const { saved } = await ask("list cities", PLAN);
    expect(saved.at(-1).content).not.toContain("genyxo-plan");
  });
});

describe("old pages in Agent mode", () => {
  const text = (n: number) =>
    `<untrusted_page_content>page ${n}</untrusted_page_content>`;
  it("keeps the last two for both kinds of models", () => {
    const openAi = [1, 2, 3].map((n) => ({
      role: "tool",
      content: JSON.stringify({ text: text(n) }),
    }));
    dropOldPages(openAi);
    expect(openAi.map(({ content }) => /page \d/.test(content))).toEqual([
      false,
      true,
      true,
    ]);
    const google = [1, 2, 3].map((n) => ({
      role: "user",
      parts: [{ functionResponse: { response: { url: "u", text: text(n) } } }],
    }));
    dropOldPages(google);
    expect(
      google.map((item) => JSON.stringify(item).includes("page ")),
    ).toEqual([false, true, true]);
    expect(google[0].parts[0].functionResponse.response.text).toBeUndefined();
    expect(google[1].parts[0].functionResponse.response.text).toBe(text(2));
  });
});
