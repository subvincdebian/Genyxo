import { NotFoundException } from "@nestjs/common";
import { FindOperator } from "typeorm";
import { ConversationStateService } from "./conversation-state.service";

type Row = Record<string, unknown> & { id: number };

const holds = (value: unknown, wanted: unknown): boolean => {
  if (!(wanted instanceof FindOperator)) return value === wanted;
  if (wanted.type === "isNull") return value === null || value === undefined;
  if (wanted.type === "moreThan") return Number(value) > Number(wanted.value);
  return (wanted.value as unknown as unknown[]).includes(value);
};

function table(rows: Row[]) {
  const find = async ({
    where,
    take = Infinity,
  }: {
    where: Record<string, unknown>;
    take?: number;
  }) =>
    rows
      .filter((row) =>
        Object.entries(where).every(([key, wanted]) => holds(row[key], wanted)),
      )
      .slice(0, take);
  const add = (row: Omit<Row, "id">) => {
    const saved = {
      ...row,
      id: Math.max(0, ...rows.map((item) => item.id)) + 1,
    };
    rows.push(saved);
    return saved;
  };
  return {
    rows,
    find,
    findOne: async (query: { where: Record<string, unknown> }) =>
      (await find(query))[0] ?? null,
    create: (row: Row) => row,
    save: async (input: Row | Row[]) =>
      Array.isArray(input) ? input.map(add) : add(input),
    insert: async (row: Row) => add(row),
    upsert: async (row: Row, keys: string[]) => {
      const old = rows.find((item) =>
        keys.every((key) => item[key] === row[key]),
      );
      if (old) Object.assign(old, row);
      else add(row);
    },
    update: async ({ id }: { id: number }, patch: object) =>
      Object.assign(rows.find((row) => row.id === id) ?? {}, patch),
  };
}

function setup() {
  const conversations = table([
    {
      id: 5,
      userId: 41,
      title: "Plan",
      projectId: 3,
      presetId: null,
      contextSummary: "start",
      summaryThroughMessageId: 20,
    },
  ]);
  const messages = table(
    Array.from({ length: 60 }, (_, index) => ({
      id: index + 1,
      userId: 41,
      conversationId: 5,
      sender: index % 2 ? "bot" : "user",
      content: `text ${index + 1}`,
      requestId: `request-${index + 1}`,
      alternativeToMessageId: index === 3 ? 2 : null,
    })),
  );
  const records = table([]);
  const all = [conversations, messages, records];
  let next = 0;
  const manager = {
    transaction: (run: (value: unknown) => unknown) => {
      next = 0;
      return run({ getRepository: () => all[next++] });
    },
  };
  const service = new ConversationStateService(
    records as never,
    { ...conversations, manager } as never,
    messages as never,
  );
  return { conversations, messages, records, service };
}

describe("ConversationStateService", () => {
  it("keeps marks, chapters and the section of the owner's chat", async () => {
    const { service } = setup();
    await service.place(41, 5, { unread: true, section: "work" });
    await service.mark(41, 5, 6, { chapter: "  Second  step ", rating: "up" });
    await service.mark(41, 5, 2, { chapter: "First" });
    expect(await service.of(41, 5)).toMatchObject({
      unread: true,
      section: "work",
      ratings: { 6: "up" },
      chapters: [
        { messageId: 2, title: "First" },
        { messageId: 6, title: "Second step" },
      ],
    });
    await service.mark(41, 5, 6, { chapter: null, rating: null });
    expect(await service.of(41, 5)).toMatchObject({
      ratings: {},
      chapters: [{ messageId: 2, title: "First" }],
    });
  });

  it("remembers every plugin that was loaded into the owner's chat", async () => {
    const { service } = setup();
    expect((await service.of(41, 5)).plugins).toEqual([]);
    expect(await service.load(41, 5, ["notion"])).toEqual(["notion"]);
    await service.load(41, 5, ["github", "notion"]);
    expect((await service.of(41, 5)).plugins).toEqual(["notion", "github"]);
    await service.mark(41, 5, 6, { rating: "up" });
    expect((await service.of(41, 5)).plugins).toEqual(["notion", "github"]);
  });

  it("refuses somebody else's chat and a question instead of an answer", async () => {
    const { service, records } = setup();
    for (const run of [
      () => service.place(42, 5, { unread: true }),
      () => service.mark(42, 5, 6, { rating: "up" }),
      () => service.mark(41, 5, 5, { rating: "up" }),
      () => service.fork(42, 5, { title: "Copy" }),
      () => service.fork(41, 5, { title: "Copy", messageId: 999 }),
    ])
      await expect(run()).rejects.toBeInstanceOf(NotFoundException);
    expect(records.rows).toHaveLength(0);
  });

  it("copies the chat up to the chosen answer and leaves the original", async () => {
    const { service, messages, conversations } = setup();
    const copy = await service.fork(41, 5, { title: "Copy", messageId: 40 });
    const copied = messages.rows.filter(
      (row) => row.conversationId === copy.id,
    );
    expect(copied.map((row) => row.content)).toEqual(
      messages.rows
        .filter(
          (row) =>
            row.conversationId === 5 &&
            row.id <= 40 &&
            row.alternativeToMessageId === null,
        )
        .map((row) => row.content),
    );
    expect(copied.every((row) => row.requestId === undefined)).toBe(true);
    const saved = conversations.rows.find((row) => row.id === copy.id);
    expect(saved).toMatchObject({ contextSummary: "start", projectId: 3 });
    expect(
      messages.rows.find((row) => row.id === saved?.summaryThroughMessageId)
        ?.content,
    ).toBe("text 20");
    expect((await service.of(41, copy.id)).forkedFrom).toEqual({
      id: 5,
      title: "Plan",
    });
    expect(
      messages.rows.filter((row) => row.conversationId === 5),
    ).toHaveLength(60);
  });

  it("drops the summary when it covers more than the copy", async () => {
    const { service, conversations } = setup();
    const copy = await service.fork(41, 5, { title: "Copy", messageId: 10 });
    expect(
      conversations.rows.find((row) => row.id === copy.id)?.contextSummary,
    ).toBeUndefined();
  });
});
