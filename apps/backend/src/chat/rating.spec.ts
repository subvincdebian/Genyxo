import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { ChatService } from "./chat.service";
import { RateAnswerDto } from "./dto/stream-message.dto";

function chatWith(meta: Record<string, unknown> | null) {
  const row = { id: 9, userId: 3, sender: "bot", conversationId: 5, meta };
  const manager = {
    findOne: jest.fn(
      async (_: unknown, { where }: { where: Record<string, unknown> }) =>
        Object.entries(where).every(
          ([key, value]) => row[key as keyof typeof row] === value,
        )
          ? row
          : null,
    ),
    exists: jest.fn(async () => true),
    update: jest.fn(
      async (
        _: unknown,
        __: unknown,
        change: { meta: Record<string, unknown> },
      ) => {
        row.meta = change.meta;
      },
    ),
  };
  const chat = Object.create(ChatService.prototype) as ChatService;
  Object.assign(chat, {
    messageRepository: {
      manager: {
        transaction: (work: (tx: typeof manager) => unknown) => work(manager),
      },
    },
  });
  return { chat, row, manager };
}

describe("Answer ratings", () => {
  it("keeps the rating beside the other metadata and clears it with null", async () => {
    const { chat, row } = chatWith({ next: ["More"], rating: "dislike" });
    await expect(chat.rateMessage(3, 9, "like")).resolves.toEqual({
      rating: "like",
    });
    expect(row.meta).toEqual({ next: ["More"], rating: "like" });
    await expect(chat.rateMessage(3, 9, null)).resolves.toEqual({
      rating: null,
    });
    expect(row.meta).toEqual({ next: ["More"] });
  });

  it("answers 404 for someone else's answer and for a question", async () => {
    const { chat, row, manager } = chatWith(null);
    await expect(chat.rateMessage(4, 9, "like")).rejects.toMatchObject({
      status: 404,
    });
    row.sender = "user";
    await expect(chat.rateMessage(3, 9, "like")).rejects.toMatchObject({
      status: 404,
    });
    row.sender = "bot";
    manager.exists.mockResolvedValueOnce(false);
    await expect(chat.rateMessage(3, 9, "like")).rejects.toMatchObject({
      status: 404,
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it.each([
    [{ rating: "like" }, 0],
    [{ rating: "dislike" }, 0],
    [{ rating: null }, 0],
    [{ rating: "love" }, 1],
    [{}, 1],
  ])("validates %j", async (body, errors) => {
    expect(await validate(plainToInstance(RateAnswerDto, body))).toHaveLength(
      errors,
    );
  });
});
