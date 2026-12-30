import { AiUsageService, CREDIT_PRICE, readUsage } from "./ai-usage.service";
import { AiUsageDaily, ServiceSetting } from "./daily.entity";
import { User } from "../users/user.entity";

function setup({ spent = 0, account = 0, credits = 0 } = {}) {
  const saved: { value?: Record<string, unknown> } = {};
  const alerts = { alert: jest.fn(async () => undefined) };
  const answers = {
    set: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    execute: jest.fn(async () => ({ affected: 1 })),
    getRawOne: async () => ({ total: spent * 1_000_000 }),
  };
  const repositories = new Map<unknown, unknown>([
    [AiUsageDaily, { createQueryBuilder: () => answers }],
    [
      ServiceSetting,
      {
        findOne: async () => (saved.value ? { value: saved.value } : null),
        save: async ({ value }: { value: Record<string, unknown> }) =>
          void (saved.value = value),
      },
    ],
    [User, { findOne: async () => ({ id: 1, credits }) }],
  ]);
  const service = new AiUsageService(
    {
      getRepository: (entity: unknown) => repositories.get(entity),
      driver: { escape: (name: string) => name },
    } as never,
    {
      getModelConfig: (name: string) =>
        name === "paid"
          ? { cost: 10, type: "text" }
          : { cost: 0, type: "text" },
    } as never,
    {
      get: async () => account * 1_000_000,
      count: async () => undefined,
    } as never,
    alerts as never,
  );
  return { service, alerts, answers };
}

describe("AI usage", () => {
  it("reads the counts of both providers", () => {
    expect(
      readUsage({
        promptTokenCount: 10,
        candidatesTokenCount: 4,
        thoughtsTokenCount: 6,
      }),
    ).toEqual({ input: 10, output: 10, cached: 0, usd: null });
    expect(
      readUsage({
        prompt_tokens: 7,
        completion_tokens: 3,
        cost: 0.02,
        prompt_tokens_details: { cached_tokens: 5 },
      }),
    ).toEqual({ input: 7, output: 3, cached: 5, usd: 0.02 });
    expect(readUsage(undefined)).toBeNull();
  });

  it("prefers the reported cost and estimates the rest", async () => {
    const { service } = setup();
    const add = jest.spyOn(service, "add").mockResolvedValue();
    const meter = service.turn(1);
    const [first, second] = [{}, {}];
    meter.read(first, { prompt_tokens: 5, completion_tokens: 1, cost: 0.1 });
    meter.read(first, { prompt_tokens: 9, completion_tokens: 2, cost: 0.5 });
    meter.read(second, { prompt_tokens: 15_000, completion_tokens: 0 });
    await meter.done("paid", 320);
    expect(add).toHaveBeenCalledWith(1, "paid", {
      failed: false,
      firstTokenMs: 320,
      input: 15_009,
      output: 2,
      cached: 0,
      usd: 0.5 + 0.5 * 10 * CREDIT_PRICE,
    });
  });

  it("has no ceiling until somebody sets one", async () => {
    const { service } = setup({ spent: 1_000 });
    await expect(service.assertOpen(1, 0)).resolves.toBeUndefined();
  });

  it("pauses only free use without a balance at the ceiling", async () => {
    const closed = setup({ spent: 10 });
    await closed.service.setLimits({ serviceUsd: 10, accountUsd: 0 }, 1);
    await expect(closed.service.assertOpen(1, 0)).rejects.toThrow("paused");
    await expect(closed.service.assertOpen(1, 5)).resolves.toBeUndefined();

    const paying = setup({ spent: 10, credits: 3 });
    await paying.service.setLimits({ serviceUsd: 10, accountUsd: 0 }, 1);
    await expect(paying.service.assertOpen(1, 0)).resolves.toBeUndefined();

    const heavy = setup({ account: 2 });
    await heavy.service.setLimits({ serviceUsd: 0, accountUsd: 2 }, 1);
    await expect(heavy.service.assertOpen(1, 0)).rejects.toThrow("paused");
  });

  it.each([
    [7, null],
    [8, "80%"],
    [10, "limit is reached"],
  ])("warns the team at 80%% and 100%% (%i of 10)", async (spent, title) => {
    const { service, alerts } = setup({ spent });
    await service.setLimits({ serviceUsd: 10, accountUsd: 0 }, 1);
    await service.media(1, "image", "studio", 5);
    if (title === null) expect(alerts.alert).not.toHaveBeenCalled();
    else
      expect(alerts.alert).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringContaining(title) }),
      );
  });
});
