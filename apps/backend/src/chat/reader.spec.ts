import { ChatService } from "./chat.service";

/** A ChatService with only what simplifyMessage and runSnippet use. */
function service(overrides: Record<string, unknown> = {}) {
  const chat = Object.create(ChatService.prototype) as ChatService &
    Record<string, any>;
  chat.logger = { warn: jest.fn(), log: jest.fn() };
  chat.configService = { get: jest.fn(() => undefined) };
  Object.assign(chat, overrides);
  return chat;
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
    expect(completeText.mock.calls[0][0]).toBe("google/gemini-3.5-flash-lite");
    // Kept beside what the message already had.
    expect(update).toHaveBeenCalledWith(
      { id: 7 },
      {
        meta: {
          route: { model: "x" },
          simplified: expect.objectContaining({
            markdown: "Plants turn sunlight into food.",
            model: "google/gemini-2.5-flash",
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
      where: { id: 7, userId: 4, sender: "bot" },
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
