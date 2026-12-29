import { UserLimits } from "./user-limits.service";

describe("UserLimits", () => {
  const shared = () => {
    const store = new Map<string, number>();
    return {
      count: async (key: string, _ttl: number, by = 1) => {
        store.set(key, (store.get(key) ?? 0) + by);
        return store.get(key)!;
      },
    } as never;
  };

  it("counts one person across every copy of the server", async () => {
    const cache = shared();
    const copies = [new UserLimits(cache), new UserLimits(cache)];
    const limit = { name: "ai", minute: 3, day: 100 };
    for (let i = 0; i < 3; i++) await copies[i % 2].spend(7, limit);
    await expect(copies[1].spend(7, limit)).rejects.toMatchObject({
      status: 429,
    });
    await copies[0].spend(8, limit);
  });

  it("keeps a daily limit and works without Redis", async () => {
    const limits = new UserLimits({ count: async () => null } as never);
    await limits.spend(7, { name: "mail", day: 1 });
    await expect(limits.spend(7, { name: "mail", day: 1 })).rejects.toThrow(
      "today's limit",
    );
  });

  it("frees the place when the work ends or fails", async () => {
    const limits = new UserLimits(shared());
    let finish!: () => void;
    const slow = limits.holding(
      7,
      "answers",
      1,
      60,
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    await Promise.resolve();
    await expect(
      limits.holding(7, "answers", 1, 60, async () => 1),
    ).rejects.toMatchObject({ status: 429 });
    finish();
    await slow;
    await expect(
      limits.holding(7, "answers", 1, 60, async () => {
        throw new Error("down");
      }),
    ).rejects.toThrow("down");
    await expect(
      limits.holding(7, "answers", 1, 60, async () => 2),
    ).resolves.toBe(2);
  });
});
