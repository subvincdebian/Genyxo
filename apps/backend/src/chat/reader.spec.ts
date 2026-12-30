import { QUALITY } from "./routing/fallback";
import {
  ChatService,
  locateExcerpt,
  takeNextSuggestions,
} from "./chat.service";

/** A ChatService with only what simplifyMessage and runSnippet use. */
function service(overrides: Record<string, unknown> = {}) {
  const chat = Object.create(ChatService.prototype) as Record<string, unknown>;
  Object.assign(
    chat,
    {
      logger: { warn: jest.fn(), log: jest.fn() },
      configService: { get: jest.fn(() => undefined) },
    },
    overrides,
  );
  return chat as unknown as ChatService;
}

describe("Reading mode's simple version", () => {
  const message = {
    id: 7,
    userId: 3,
    sender: "bot",
    content:
      "Photosynthesis converts light energy into chemical energy stored in glucose.",
    meta: { route: { model: "x" } },
  };

  it("is written once by the first model that answers, and kept with the message", async () => {
    const update = jest.fn();
    const completeText = jest
      .fn()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValueOnce(
        "```markdown\nPlants turn sunlight into food.\n```",
      );
    const chat = service({
      messageRepository: { findOne: jest.fn(async () => message), update },
      completeText,
    });
    const result = await chat.simplifyMessage(3, 7);
    expect(result).toEqual({
      markdown: "Plants turn sunlight into food.",
      cached: false,
    });
    expect(completeText).toHaveBeenCalledTimes(2);
    expect(completeText.mock.calls[0][0]).toBe("google/gemini-3.8-flash");
    // Kept beside what the message already had.
    expect(update).toHaveBeenCalledWith(
      { id: 7 },
      {
        meta: {
          route: { model: "x" },
          simplified: expect.objectContaining({
            markdown: "Plants turn sunlight into food.",
            model: "groq/openai/gpt-oss-120b",
          }),
        },
      },
    );
  });

  it("comes from the message when it was made before", async () => {
    const completeText = jest.fn();
    const chat = service({
      messageRepository: {
        findOne: jest.fn(async () => ({
          ...message,
          meta: { simplified: { markdown: "Saved.", model: "m", at: "t" } },
        })),
      },
      completeText,
    });
    expect(await chat.simplifyMessage(3, 7)).toEqual({
      markdown: "Saved.",
      cached: true,
    });
    expect(completeText).not.toHaveBeenCalled();
  });

  it("is only for the user's own answers", async () => {
    const findOne = jest.fn(async () => null);
    const chat = service({ messageRepository: { findOne } });
    await expect(chat.simplifyMessage(4, 7)).rejects.toThrow(
      "Answer not found",
    );
    expect(findOne).toHaveBeenCalledWith({
      where: {
        id: 7,
        userId: 4,
        sender: "bot",
        conversation: { userId: 4 },
      },
    });
  });
});

describe("running a code block", () => {
  it("returns its output and only small pictures", async () => {
    const run = jest.fn(async () => ({
      ok: true,
      stdout: "5\n",
      stderr: "",
      error: null,
      seconds: 0.2,
      inputs: [],
      files: [
        { name: "plot.png", mime: "image/png", size: 1200, data: "AAA" },
        { name: "data.csv", mime: "text/csv", size: 10, data: "BBB" },
        { name: "huge.png", mime: "image/png", size: 9_000_000, data: "CCC" },
      ],
    }));
    const chat = service({ sandbox: { available: true, run } });
    const result = await chat.runSnippet("print(2 + 3)");
    expect(run).toHaveBeenCalledWith("print(2 + 3)", [], 20);
    expect(result).toMatchObject({ ok: true, stdout: "5\n", seconds: 0.2 });
    expect(result.files.map((file) => file.name)).toEqual(["plot.png"]);
  });

  it("says so when no sandbox is set up", async () => {
    const chat = service({ sandbox: { available: false } });
    await expect(chat.runSnippet("print(1)")).rejects.toThrow(
      "Running code is not available right now",
    );
  });
});

describe("rewriting part of an answer", () => {
  const content = [
    "## Setup",
    "",
    "Install the package with npm. It takes about a minute on a fast connection and needs Node 22.",
    "",
    "Then run the build.",
  ].join("\n");
  const message = { id: 9, userId: 3, sender: "bot", content, meta: null };

  it("replaces only the excerpt the model found, and keeps the old version for Undo", async () => {
    const update = jest.fn();
    const completeText = jest.fn(async () =>
      JSON.stringify({
        // Whitespace may differ from the saved answer.
        find: "Install the package with npm.  It takes about a minute on a fast connection and needs Node 22.",
        replace: "Install it with `npm i` (Node 22, about a minute).",
      }),
    );
    const chat = service({
      messageRepository: { findOne: jest.fn(async () => message), update },
      completeText,
    });
    const result = await chat.reviseMessage(
      3,
      9,
      "Install the package with npm. It takes about a minute",
      "Make it shorter",
    );
    expect(result.content).toBe(
      "## Setup\n\nInstall it with `npm i` (Node 22, about a minute).\n\nThen run the build.",
    );
    expect(result.before).toBe(
      "Install the package with npm. It takes about a minute on a fast connection and needs Node 22.",
    );
    const saved = update.mock.calls[0][1];
    expect(saved.content).toBe(result.content);
    expect(saved.meta.revisions).toEqual([
      expect.objectContaining({ content, instruction: "Make it shorter" }),
    ]);
  });

  it("never edits text the answer does not contain", async () => {
    const update = jest.fn();
    const completeText = jest.fn(async () =>
      JSON.stringify({ find: "A sentence that is not there.", replace: "x" }),
    );
    const chat = service({
      messageRepository: { findOne: jest.fn(async () => message), update },
      completeText,
    });
    await expect(
      chat.reviseMessage(3, 9, "Then run the build.", "Shorter"),
    ).rejects.toThrow("could not be rewritten");
    expect(update).not.toHaveBeenCalled();
    expect(completeText).toHaveBeenCalledTimes(QUALITY.length);
  });

  it("undoes the last rewrite", async () => {
    const update = jest.fn();
    const chat = service({
      messageRepository: {
        findOne: jest.fn(async () => ({
          ...message,
          content: "new",
          meta: { revisions: [{ content: "old", instruction: "x", at: "t" }] },
        })),
        update,
      },
    });
    expect(await chat.undoRevision(3, 9)).toEqual({
      content: "old",
      canUndo: false,
    });
    expect(update).toHaveBeenCalledWith(
      { id: 9 },
      { content: "old", meta: { revisions: [] } },
    );
  });
});

describe("finding an excerpt", () => {
  it("matches exactly or across different whitespace", () => {
    expect(locateExcerpt("a b\n\nc d", "b\n\nc")).toEqual({ start: 2, end: 6 });
    expect(locateExcerpt("one  two\nthree", "two three")).toEqual({
      start: 5,
      end: 14,
    });
    expect(locateExcerpt("one two", "three")).toBeNull();
  });
});

describe("suggested next messages", () => {
  it("are taken out of the answer, cleaned and capped at three", () => {
    const answer = [
      "Photosynthesis makes sugar from light.",
      "",
      "```genyxo-next",
      '["Show the  equation", "Compare it with respiration", "Show the  equation", "", "Quiz me", "One more"]',
      "```",
      "",
      "```genyxo-sources",
      '{"sources":[]}',
      "```",
    ].join("\n");
    expect(takeNextSuggestions(answer)).toEqual({
      text: 'Photosynthesis makes sugar from light.\n\n```genyxo-sources\n{"sources":[]}\n```',
      next: ["Show the equation", "Compare it with respiration", "Quiz me"],
    });
  });

  it("drops a block the model did not finish", () => {
    expect(takeNextSuggestions('Done.\n\n```genyxo-next\n["Show')).toEqual({
      text: "Done.",
      next: [],
    });
  });

  it("are saved in the message's meta, never in its text", async () => {
    const create = jest.fn((value: object) => value);
    const chat = service({
      messageRepository: {
        create,
        save: jest.fn(async (value: object) => ({ ...value, id: 5 })),
      },
      conversationRepository: { update: jest.fn() },
      pricingService: { getModelConfig: jest.fn() },
    });
    await chat.saveMessage(
      { id: 1 } as never,
      'Answer.\n\n```genyxo-next\n["Go deeper"]\n```',
      "bot",
      "m",
      3,
      undefined,
      null,
      null,
      null,
      null,
      { plan: [] },
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        content: "Answer.",
        meta: { plan: [], next: ["Go deeper"] },
      }),
    );
  });
});
