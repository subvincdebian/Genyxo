import { describeSchedule, nextRun, Repeat, zonedTime } from "./schedule";
import {
  answerPreview,
  ScheduledService,
  streamedTokens,
} from "./scheduled.service";
import { describeTaskFences, taskFence, taskRunContent } from "./task-tools";
import { ShareService } from "../share/share.service";
import { TemporalService } from "../../temporal/temporal.service";

describe("schedule", () => {
  it("turns a wall-clock time in a time zone into the right instant, DST included", () => {
    expect(zonedTime(2026, 1, 15, 8, 0, "Europe/Kyiv").toISOString()).toBe(
      "2026-01-15T06:00:00.000Z",
    );
    expect(zonedTime(2026, 7, 15, 8, 0, "Europe/Kyiv").toISOString()).toBe(
      "2026-07-15T05:00:00.000Z",
    );
    expect(zonedTime(2026, 7, 15, 8, 0, "America/New_York").toISOString()).toBe(
      "2026-07-15T12:00:00.000Z",
    );
  });

  it("finds the next run for each repeat", () => {
    const after = new Date("2026-10-26T18:00:00Z"); // Monday 20:00 in Kyiv
    const at = (repeat: Repeat, time: string, date = "2026-10-26") =>
      nextRun({ repeat, time, date }, "Europe/Kyiv", after)?.toISOString();
    expect(at("once", "20:19")).toBe("2026-10-26T18:19:00.000Z");
    expect(at("once", "19:00")).toBeUndefined();
    expect(at("daily", "08:00")).toBe("2026-10-27T06:00:00.000Z");
    expect(at("daily", "21:30")).toBe("2026-10-26T19:30:00.000Z");
    // Friday morning, then the weekend is skipped.
    expect(
      nextRun(
        { repeat: "weekdays", time: "08:00", date: "2026-10-26" },
        "Europe/Kyiv",
        new Date("2026-10-30T07:00:00Z"),
      )?.toISOString(),
    ).toBe("2026-11-02T06:00:00.000Z");
    expect(at("weekly", "09:00", "2026-10-21")).toBe(
      "2026-10-28T07:00:00.000Z",
    );
    // The 31st runs on the last day of a shorter month.
    expect(
      nextRun(
        { repeat: "monthly", time: "09:00", date: "2026-10-31" },
        "UTC",
        new Date("2026-11-01T00:00:00Z"),
      )?.toISOString(),
    ).toBe("2026-11-30T09:00:00.000Z");
    expect(
      describeSchedule({
        repeat: "weekdays",
        time: "08:00",
        date: "2026-10-26",
      }),
    ).toBe("Every weekday at 08:00");
  });

  it.each([
    ["2027-01-31", "2027-02-01", "2027-02-28"],
    ["2028-01-31", "2028-02-01", "2028-02-29"],
    ["2028-01-31", "2028-04-01", "2028-04-30"],
    ["2028-01-31", "2028-05-01", "2028-05-31"],
    ["2028-01-29", "2028-02-01", "2028-02-29"],
    ["2027-01-29", "2027-02-01", "2027-02-28"],
  ])(
    "preserves legacy month-end clipping for %s after %s",
    (date, after, expected) => {
      expect(
        nextRun(
          { repeat: "monthly", time: "09:00", date },
          "UTC",
          new Date(`${after}T00:00:00Z`),
        )?.toISOString(),
      ).toBe(`${expected}T09:00:00.000Z`);
    },
  );
});

describe("task fences", () => {
  it("shows the model plain sentences instead of task cards and runs", () => {
    const run = taskRunContent({
      id: 4,
      title: "Hello",
      prompt: "Say «Привіт».",
    });
    expect(describeTaskFences(run)).toBe(
      "Scheduled task “Hello” is running now. Do it: Say «Привіт».",
    );
    expect(
      describeTaskFences(`✅ Done.${taskFence({ id: 4, title: "Hello" })}`),
    ).toContain("[Scheduled task #4: Hello]");
  });
});

/** In-memory repositories with just what the services use. */
function fakeRepos() {
  let nextId = 10;
  const repo = (rows: any[]) => ({
    rows,
    create: (value: any) => ({ ...value }),
    save: async (value: any) => {
      if (!value.id)
        Object.assign(value, {
          id: nextId++,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      const index = rows.findIndex((row) => row.id === value.id);
      if (index >= 0) rows[index] = value;
      else rows.push(value);
      return value;
    },
    createQueryBuilder: () => ({
      delete: () => ({
        where: (
          _sql: string,
          params?: { userId?: number; ids?: number[] },
        ) => ({
          execute: async () => {
            if (params?.ids?.length) {
              for (let i = rows.length - 1; i >= 0; i--) {
                if (
                  params.ids.includes(rows[i].id) &&
                  (params.userId === undefined ||
                    rows[i].userId === params.userId)
                ) {
                  rows.splice(i, 1);
                }
              }
            }
            return { affected: params?.ids?.length ?? 0 };
          },
        }),
      }),
    }),
    count: async ({ where }: any) =>
      rows.filter((row) => row.userId === where.userId).length,
    find: async ({ where }: any) =>
      rows.filter((row) =>
        Object.entries(where).every(([key, value]) => row[key] === value),
      ),
    findOne: async ({ where }: any) =>
      rows.find((row) =>
        Object.entries(where).every(([key, value]) => row[key] === value),
      ) || null,
    delete: async ({ id }: any) => {
      rows.splice(
        rows.findIndex((row) => row.id === id),
        1,
      );
    },
  });
  const base = repo([]);
  let tail = Promise.resolve();
  let insideTransaction = false;
  const records = Object.assign(base, {
    manager: {
      transaction: async <T>(
        isolation: string,
        action: (manager: { getRepository: () => typeof base }) => Promise<T>,
      ): Promise<T> => {
        expect(isolation).toBe("READ COMMITTED");
        const previous = tail;
        let release!: () => void;
        tail = new Promise((resolve) => {
          release = resolve;
        });
        await previous;
        insideTransaction = true;
        try {
          return await action({
            getRepository: () => ({
              ...base,
              findOne: async (options: any) => {
                expect(options.lock).toEqual({ mode: "pessimistic_write" });
                expect(options.where).toMatchObject({
                  id: expect.any(Number),
                  userId: expect.any(Number),
                  kind: "task",
                });
                const row = await base.findOne(options);
                return row ? structuredClone(row) : null;
              },
            }),
          });
        } finally {
          insideTransaction = false;
          release();
        }
      },
    },
  });
  return {
    records,
    conversations: repo([{ id: 3, userId: 1, title: "Chat" }]),
    inTransaction: () => insideTransaction,
  };
}

describe("scheduled service", () => {
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };

  async function claimedTaskFixture() {
    const { records, conversations, inTransaction } = fakeRepos();
    const deductCredits = jest.fn(async () => {
      expect(inTransaction()).toBe(false);
      return true;
    });
    const entered = deferred();
    const allowFinish = deferred();
    const processStreamingMessage = jest.fn(async () => {
      expect(inTransaction()).toBe(false);
      entered.resolve();
      await allowFinish.promise;
    });
    const notify = jest.fn(async () => {
      expect(inTransaction()).toBe(false);
    });
    const service = new ScheduledService(
      records as any,
      conversations as any,
      { deductCredits } as any,
      { getModelConfig: () => ({ cost: 1 }) } as any,
      { get: () => ({ processStreamingMessage }) } as any,
      { notify } as any,
    );
    await service.create(
      1,
      {
        title: "Test",
        prompt: "Fixture",
        repeat: "daily",
        date: "2090-01-28",
        time: "09:00",
      },
      { conversationId: 3, timezone: "UTC" },
    );
    return {
      service,
      records,
      entered,
      allowFinish,
      deductCredits,
      processStreamingMessage,
      notify,
      staleInput: structuredClone(records.rows[0]),
    };
  }

  it("commits one owner-scoped lease before calling chat and keeps it across an edit", async () => {
    const f = await claimedTaskFixture();
    const running = f.service.run(f.staleInput, true);
    try {
      await f.entered.promise;
      const active = f.records.rows[0].data;
      expect(active.runningLease).toEqual(expect.any(String));
      expect(active.runningSince).toEqual(expect.any(String));
      await f.service.update(1, f.staleInput.id, {
        title: "Edited during run",
      });
      expect(f.records.rows[0].data).toMatchObject({
        title: "Edited during run",
        runningLease: active.runningLease,
        runningSince: active.runningSince,
      });
      await f.service.run({ ...f.staleInput, userId: 2 }, true);
      await f.service.run(f.staleInput, true);
      expect(f.deductCredits).toHaveBeenCalledTimes(1);
      expect(f.processStreamingMessage).toHaveBeenCalledTimes(1);
    } finally {
      f.allowFinish.resolve();
      await running;
    }
    expect(f.records.rows[0].data).toMatchObject({
      title: "Edited during run",
      runningSince: null,
      runs: 1,
      lastError: null,
    });
    expect(f.records.rows[0].data).not.toHaveProperty("runningLease");
    expect(f.notify).toHaveBeenCalledTimes(1);
  });

  it.each(["paused", "completed"])(
    "uses fresh %s state to skip late automatic work but allows explicit manual runs",
    async (status) => {
      const f = await claimedTaskFixture();
      expect(f.staleInput.data.status).toBe("active");
      f.records.rows[0].data.status = status;

      await expect(f.service.run(f.staleInput, true)).resolves.toBe(
        "not-admitted",
      );
      expect(f.deductCredits).not.toHaveBeenCalled();
      expect(f.processStreamingMessage).not.toHaveBeenCalled();
      expect(f.notify).not.toHaveBeenCalled();
      expect(f.records.rows[0].data).toMatchObject({ status, runs: 0 });
      expect(f.records.rows[0].data).not.toHaveProperty("runningSince");
      expect(f.records.rows[0].data).not.toHaveProperty("runningLease");

      f.allowFinish.resolve();
      await expect(f.service.run(f.staleInput, false)).resolves.toBe(
        "recorded",
      );
      expect(f.deductCredits).toHaveBeenCalledTimes(1);
      expect(f.processStreamingMessage).toHaveBeenCalledTimes(1);
      expect(f.notify).toHaveBeenCalledTimes(1);
      expect(f.records.rows[0].data).toMatchObject({ status, runs: 1 });
    },
  );

  it("does not let a stale completion reset or notify for a successor lease", async () => {
    const f = await claimedTaskFixture();
    const running = f.service.run(f.staleInput, true);
    try {
      await f.entered.promise;
      const current = f.records.rows[0].data;
      // Same timestamp deliberately: identity must not rely on millisecond precision.
      f.records.rows[0].data = {
        ...current,
        runningLease: "replacement-fixture",
      };
    } finally {
      f.allowFinish.resolve();
      await expect(running).resolves.toBe("unconfirmed");
    }
    expect(f.records.rows[0].data).toMatchObject({
      runningLease: "replacement-fixture",
      runningSince: expect.any(String),
      runs: 0,
    });
    expect(f.notify).not.toHaveBeenCalled();
  });

  it("reclaims an expired canonical lease but fails closed on malformed state", async () => {
    const f = await claimedTaskFixture();
    f.records.rows[0].data.runningSince = "not-a-time";
    await f.service.run(f.staleInput, true);
    expect(f.deductCredits).not.toHaveBeenCalled();
    f.records.rows[0].data.runningSince = "2020-01-01T00:00:00.000Z";
    f.records.rows[0].data.runningLease = "expired-fixture";
    const running = f.service.run(f.staleInput, true);
    try {
      await f.entered.promise;
      expect(f.records.rows[0].data.runningLease).not.toBe("expired-fixture");
    } finally {
      f.allowFinish.resolve();
      await running;
    }
    expect(f.deductCredits).toHaveBeenCalledTimes(1);
  });

  it("does not report success or call credit/provider when claim storage fails", async () => {
    const f = await claimedTaskFixture();
    const fault = new Error("fixture: primary write unavailable");
    jest.spyOn(f.records.manager, "transaction").mockRejectedValueOnce(fault);
    await expect(f.service.run(f.staleInput, true)).rejects.toBe(fault);
    expect(f.deductCredits).not.toHaveBeenCalled();
    expect(f.processStreamingMessage).not.toHaveBeenCalled();
    expect(f.notify).not.toHaveBeenCalled();
    expect(f.records.rows[0].data).not.toHaveProperty("runningLease");
  });

  it("rejects an ambiguous Temporal slot before writes but allows pausing an old calendar", async () => {
    const { records, conversations, inTransaction } = fakeRepos();
    const deps = [
      records,
      conversations,
      {},
      { getModelConfig: () => undefined },
      {},
    ] as any;
    const upsertTaskSchedule = jest.fn().mockResolvedValue(undefined);
    const pauseTaskSchedule = jest.fn(async () => {
      expect(inTransaction()).toBe(false);
    });
    const service = new ScheduledService(
      deps[0],
      deps[1],
      deps[2],
      deps[3],
      deps[4],
      undefined,
      { upsertTaskSchedule, pauseTaskSchedule } as any,
    );
    const input = {
      title: "Fold",
      prompt: "Fixture",
      repeat: "daily",
      date: "2027-11-07",
      time: "01:30",
      timezone: "America/New_York",
    };
    await expect(service.create(1, input)).rejects.toThrow(
      /missing or ambiguous/i,
    );
    expect(records.rows).toHaveLength(0);
    expect(conversations.rows).toHaveLength(1);
    expect(upsertTaskSchedule).not.toHaveBeenCalled();

    const former = new ScheduledService(
      deps[0],
      deps[1],
      deps[2],
      deps[3],
      deps[4],
    );
    const old = await former.create(1, input);
    await expect(
      service.update(1, old.id, { status: "paused" }),
    ).resolves.toMatchObject({
      status: "paused",
    });
    expect(pauseTaskSchedule).toHaveBeenCalledWith(old.id);
    expect(upsertTaskSchedule).not.toHaveBeenCalled();
  });

  it("refuses unsupported Temporal schedules before writes, but preserves editing and pausing old rows", async () => {
    const { records, conversations } = fakeRepos();
    const deps = [
      records,
      conversations,
      { deductCredits: async () => true },
      { getModelConfig: () => undefined },
      {},
    ] as const;
    const upsertTaskSchedule = jest.fn().mockResolvedValue(undefined);
    const pauseTaskSchedule = jest.fn().mockResolvedValue(undefined);
    const service = new ScheduledService(
      deps[0] as any,
      deps[1] as any,
      deps[2] as any,
      deps[3] as any,
      deps[4] as any,
      undefined,
      { upsertTaskSchedule, pauseTaskSchedule } as any,
    );
    const legacyService = new ScheduledService(
      deps[0] as any,
      deps[1] as any,
      deps[2] as any,
      deps[3] as any,
      deps[4] as any,
    );
    const input = {
      title: "Fixture",
      prompt: "Fixture",
      repeat: "monthly",
      time: "09:00",
    };
    for (const day of [29, 30, 31]) {
      await expect(
        service.create(1, { ...input, date: `2090-01-${day}` }),
      ).rejects.toThrow(/29–31/);
    }
    expect(records.rows).toHaveLength(0);
    expect(conversations.rows).toHaveLength(1);
    expect(upsertTaskSchedule).not.toHaveBeenCalled();

    const old = await legacyService.create(1, { ...input, date: "2090-01-31" });
    await expect(
      service.update(1, old.id, { date: "2090-03-31" }),
    ).rejects.toThrow(/29–31/);
    expect(records.rows[0].data.schedule.date).toBe("2090-01-31");
    await service.update(1, old.id, { title: "Still editable" });
    expect(upsertTaskSchedule).not.toHaveBeenCalled();
    pauseTaskSchedule.mockRejectedValueOnce(new Error("Fake outage"));
    await expect(
      service.update(1, old.id, { status: "paused" }),
    ).rejects.toThrow("Fake outage");
    expect(records.rows[0].data.status).toBe("active");
    expect((await service.update(1, old.id, { status: "paused" })).status).toBe(
      "paused",
    );
    expect(records.rows[0].data.schedule.date).toBe("2090-01-31");
    expect(pauseTaskSchedule).toHaveBeenCalledWith(old.id);
    await expect(
      service.update(1, old.id, { status: "active" }),
    ).rejects.toThrow(/29–31/);
    expect(records.rows[0].data.status).toBe("paused");
    expect(upsertTaskSchedule).not.toHaveBeenCalled();

    const corrected = await service.update(1, old.id, {
      date: "2090-01-28",
      status: "active",
    });
    expect(corrected.status).toBe("active");
    expect(upsertTaskSchedule).toHaveBeenCalledWith(
      old.id,
      1,
      {
        repeat: "monthly",
        time: "09:00",
        date: "2090-01-28",
      },
      "UTC",
      "active",
    );
  });

  it("checks native calendar support before opening a Temporal client, with no clamping", async () => {
    const handle = {
      update: jest.fn().mockRejectedValue(new Error("Not found")),
      pause: jest.fn(),
    };
    const schedule = {
      getHandle: jest.fn().mockReturnValue(handle),
      create: jest.fn(),
    };
    const adapter = new TemporalService({ get: jest.fn() } as any);
    const getClient = jest
      .spyOn(adapter, "getClient")
      .mockResolvedValue({ schedule } as any);
    await expect(
      adapter.upsertTaskSchedule(
        123,
        1,
        { date: "2090-01-31", repeat: "monthly", time: "07:30" },
        "UTC",
        "active",
      ),
    ).rejects.toThrow(/29–31/);
    expect(getClient).not.toHaveBeenCalled();
    await adapter.upsertTaskSchedule(
      123,
      1,
      { date: "2090-01-28", repeat: "monthly", time: "07:30" },
      "UTC",
      "active",
    );
    expect(schedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        spec: {
          calendars: [{ dayOfMonth: 28, hour: 7, minute: 30 }],
          timezone: "UTC",
          startAt: new Date("2090-01-28T07:30:00.000Z"),
        },
      }),
    );
    schedule.getHandle.mockClear();
    handle.update.mockClear();
    schedule.create.mockClear();
    await adapter.pauseTaskSchedule(123);
    expect(schedule.getHandle).toHaveBeenCalledWith("genyxo-task-123");
    expect(handle.pause).toHaveBeenCalledTimes(1);
    expect(handle.update).not.toHaveBeenCalled();
    expect(schedule.create).not.toHaveBeenCalled();
  });

  it("creates a task from the model's tool call and runs it into its chat", async () => {
    const { records, conversations } = fakeRepos();
    const calls: any[][] = [];
    const chat = {
      processStreamingMessage: async (...args: any[]) => {
        calls.push(args);
        args[6].write('data: {"token":"Привіт"}\n\n');
      },
    };
    const credits: number[] = [];
    const service = new ScheduledService(
      records as any,
      conversations as any,
      {
        deductCredits: async (_user: number, cost: number) => {
          credits.push(cost);
          return true;
        },
      } as any,
      { getModelConfig: () => ({ cost: 2 }) } as any,
      { get: () => chat } as any,
    );
    const task = await service.create(
      1,
      {
        title: "Привіт через хвилину",
        prompt: "Напиши «Привіт».",
        repeat: "once",
        inMinutes: 1,
      },
      {
        conversationId: 3,
        model: "google/gemini-3.5-flash-lite",
        timezone: "Europe/Kyiv",
      },
    );
    expect(task).toMatchObject({
      status: "active",
      conversationId: 3,
      summary: expect.stringMatching(/^Once on /),
    });
    expect(new Date(task.nextRunAt!).getTime()).toBeGreaterThan(Date.now());

    await service.run(records.rows[0], true);
    expect(credits).toEqual([2]);
    expect(calls[0].slice(0, 4)).toEqual([
      1,
      "Напиши «Привіт».",
      "google/gemini-3.5-flash-lite",
      3,
    ]);
    expect(calls[0][10].scheduledTask).toEqual({
      id: task.id,
      title: "Привіт через хвилину",
      prompt: "Напиши «Привіт».",
    });
    // A one-off task whose time has come is done after its run.
    records.rows[0].data.schedule.date = "2020-01-01";
    await service.run(records.rows[0], true);
    expect(await service.get(1, task.id)).toMatchObject({
      status: "completed",
      runs: 2,
      lastError: null,
      nextRunAt: null,
    });
  });

  it("pauses after five failures in a row, says so once and lists the runs", async () => {
    const rows: any[] = [];
    const records = {
      rows,
      count: async () => 0,
      create: (row: any) => row,
      save: async (row: any) => {
        if (!row.id) {
          row.id = 1;
          rows.push(row);
        }
        return row;
      },
      findOne: async ({ where }: any) =>
        rows.find(
          (row) => row.id === where.id && row.userId === where.userId,
        ) ?? null,
      manager: {
        transaction: (_level: string, run: any) =>
          run({ getRepository: () => records }),
      },
    };
    const notify = jest.fn(async () => undefined);
    const pauseTaskSchedule = jest.fn(async () => undefined);
    const service = new ScheduledService(
      records as any,
      {
        findOne: async () => ({ id: 3 }),
        find: async () => [{ id: 3, publicId: "key" }],
      } as any,
      { deductCredits: async () => false } as any,
      { getModelConfig: () => ({ cost: 2 }) } as any,
      { get: () => ({}) } as any,
      { notify } as any,
      { upsertTaskSchedule: async () => undefined, pauseTaskSchedule } as any,
    );
    const task = await service.create(
      1,
      {
        title: "News",
        prompt: "News",
        repeat: "daily",
        time: "09:00",
        notify: "none",
      },
      { conversationId: 3, timezone: "UTC" },
    );
    for (let run = 0; run < 6; run += 1) await service.run(rows[0], true);
    expect(await service.get(1, task.id)).toMatchObject({
      status: "paused",
      runs: 5,
      failures: 5,
    });
    expect(pauseTaskSchedule).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ title: "Scheduled task paused: News" }),
    );
    const { items } = await service.history(1, task.id);
    expect(items).toHaveLength(5);
    expect(items[0]).toMatchObject({
      status: "failed",
      error: "Not enough credits",
      cost: 0,
      conversationId: 3,
      link: "/c/key",
    });
    await expect(service.history(2, task.id)).rejects.toThrow("not found");
  });

  it("keeps the error when a run fails and validates edits", async () => {
    const { records, conversations } = fakeRepos();
    const chat = {
      processStreamingMessage: async (...args: any[]) => {
        args[6].write('data: {"error":"Model is busy"}\n\n');
      },
    };
    const service = new ScheduledService(
      records as any,
      conversations as any,
      { deductCredits: async () => true } as any,
      { getModelConfig: () => undefined } as any,
      { get: () => chat } as any,
    );
    const task = await service.create(
      1,
      {
        title: "Morning briefing",
        prompt: "Weather and news",
        repeat: "daily",
        time: "08:00",
      },
      { timezone: "Europe/Kyiv" },
    );
    // Made on the Scheduled page, it gets its own chat.
    expect(conversations.rows.at(-1)).toMatchObject({
      title: "Morning briefing",
      userId: 1,
    });
    await expect(service.run(records.rows[0], true)).resolves.toBe(
      "recorded-failure",
    );
    expect(await service.get(1, task.id)).toMatchObject({
      status: "active",
      lastError: "Model is busy",
    });
    await expect(service.update(1, task.id, { time: "25:00" })).rejects.toThrow(
      /Schedule needs/,
    );
    expect(
      await service.update(1, task.id, { status: "paused" }),
    ).toMatchObject({
      status: "paused",
      nextRunAt: null,
    });
    await expect(service.get(2, task.id)).rejects.toThrow("Task not found");
  });

  it("starts a new chat for every run in the owner's project and stays quiet when asked", async () => {
    const { records, conversations } = fakeRepos();
    Object.assign(records.manager, {
      getRepository: () => ({
        findOne: async ({ where }: any) =>
          where.id === 7 && where.userId === 1 ? { id: 7 } : null,
      }),
    });
    const chats: number[] = [];
    let failure = "";
    const notify = jest.fn(async () => undefined);
    const service = new ScheduledService(
      records as any,
      conversations as any,
      { deductCredits: async () => true } as any,
      { getModelConfig: () => ({ cost: 0 }) } as any,
      {
        get: () => ({
          processStreamingMessage: async (...args: any[]) => {
            chats.push(args[3]);
            if (failure) args[6].write(`data: {"error":"${failure}"}\n\n`);
          },
        }),
      } as any,
      { notify } as any,
    );
    const input = {
      title: "Digest",
      prompt: "News",
      repeat: "daily",
      time: "08:00",
      projectId: 7,
      newChat: true,
      notify: "errors",
    };
    await expect(service.create(2, input)).rejects.toThrow("Project not found");
    await expect(
      service.create(1, { ...input, notify: "loud" }),
    ).rejects.toThrow("notify must be");
    const task = await service.create(1, input);
    expect(task).toMatchObject({
      projectId: 7,
      newChat: true,
      notify: "errors",
      conversationId: null,
    });
    await service.run(records.rows[0], true);
    await service.run(records.rows[0], true);
    expect(new Set(chats).size).toBe(2);
    expect(conversations.rows.at(-1)).toMatchObject({
      projectId: 7,
      userId: 1,
    });
    expect(notify).not.toHaveBeenCalled();
    failure = "Model is busy";
    await service.run(records.rows[0], true);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(
      await service.update(1, task.id, { projectId: null, newChat: false }),
    ).toMatchObject({ projectId: null, newChat: false, conversationId: null });
  });
});

describe("shared chats", () => {
  it("shares a snapshot and shows strangers no private cards", async () => {
    const { records, conversations } = fakeRepos();
    const messages: any[] = [
      {
        id: 1,
        conversationId: 3,
        sender: "user",
        content: "Hi",
        files: [{ name: "a.pdf" }],
        alternativeToMessageId: null,
      },
      {
        id: 2,
        conversationId: 3,
        sender: "bot",
        model: "m",
        content:
          'Hello\n\n```genyxo-memory\n{"action":"saved","fact":"x"}\n```\n\n```genyxo-media\n{"id":"abc","kind":"image","status":"done","title":"Cat"}\n```',
        alternativeToMessageId: null,
      },
    ];
    const messageRepo = {
      findOne: async () => messages.at(-1),
      find: async ({ where }: any) =>
        messages.filter((message) => message.id <= where.id.value),
    };
    const service = new ShareService(
      records as any,
      conversations as any,
      messageRepo as any,
    );
    const link: any = await service.share(1, 3);
    expect(link).toMatchObject({ shared: true, upToDate: true });
    messages.push({
      id: 3,
      conversationId: 3,
      sender: "user",
      content: "Later, private",
      files: [],
      alternativeToMessageId: null,
    });
    expect(await service.status(1, 3)).toMatchObject({ upToDate: false });
    const page = await service.publicView(link.token);
    expect(page.title).toBe("Chat");
    expect(page.messages).toEqual([
      {
        id: 1,
        role: "user",
        content: "Hi",
        attachments: [],
      },
      {
        id: 2,
        role: "assistant",
        content: "Hello\n\n![Cat](/api/chat/media/abc)",
        attachments: [],
      },
    ]);
    await expect(service.share(2, 3)).rejects.toThrow("Chat not found");
    await service.unshare(1, 3);
    await expect(service.publicView(link.token)).rejects.toThrow(
      "Link not found",
    );
  });
});

describe("reminder preview", () => {
  it("collects streamed tokens and keeps a plain opening of the answer", () => {
    const chunk = [
      'data: {"status":"activity","step":"Thinking"}',
      'data: {"token":"**Time** to ","conversationId":1}',
      `data: ${JSON.stringify({ token: "drink water.\n\n```js\nx()\n```" })}`,
      "data: [DONE]",
    ].join("\n");
    const text = streamedTokens(chunk);
    expect(text).toBe("**Time** to drink water.\n\n```js\nx()\n```");
    expect(answerPreview(text)).toBe("Time to drink water.");
    expect(answerPreview("")).toBeUndefined();
    expect(answerPreview("a ".repeat(200))?.length).toBeLessThanOrEqual(220);
  });
});
