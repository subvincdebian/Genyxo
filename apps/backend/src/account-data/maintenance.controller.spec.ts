import { MaintenanceLog } from "../metrics/maintenance-log.service";
import { MaintenanceController } from "./maintenance.controller";

describe("MaintenanceController", () => {
  const before = process.env.CRON_SECRET;
  afterEach(() => {
    if (before === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = before;
  });
  const setup = () => {
    const deletion = { runDue: jest.fn(async () => 2) };
    const invoices = {
      eraseExpired: jest.fn(async () => {
        throw new Error("down");
      }),
    };
    const audit = { forgetOld: jest.fn(async () => 5) };
    return {
      deletion,
      controller: new MaintenanceController(
        deletion as never,
        invoices as never,
        audit as never,
        { forgetOld: jest.fn(async () => 3) } as never,
        { purgeExpired: jest.fn(async () => 1) } as never,
        { drainTitleQueue: jest.fn(async () => undefined) } as never,
      ),
    };
  };

  it("is closed without the cron secret", async () => {
    const { controller, deletion } = setup();
    delete process.env.CRON_SECRET;
    await expect(controller.run("Bearer ")).rejects.toThrow("Unauthorized");
    process.env.CRON_SECRET = "a-long-cron-secret";
    await expect(controller.run("Bearer wrong")).rejects.toThrow();
    expect(deletion.runDue).not.toHaveBeenCalled();
  });

  it("counts the metrics too and keeps the result for the System screen", async () => {
    process.env.CRON_SECRET = "a-long-cron-secret";
    const log = {
      steps: () => ({ metrics: async () => 30 }),
      due: async () => true,
      save: jest.fn(async () => undefined),
    };
    const controller = new MaintenanceController(
      { runDue: async () => 0 } as never,
      { eraseExpired: async () => 0 } as never,
      { forgetOld: async () => 0 } as never,
      { forgetOld: async () => 0 } as never,
      { purgeExpired: async () => 0 } as never,
      { drainTitleQueue: async () => undefined } as never,
      log as never,
    );
    const report = await controller.run("Bearer a-long-cron-secret");
    expect(report).toEqual({
      accounts: 0,
      invoices: 0,
      audit: 0,
      notifications: 0,
      trash: 0,
      titles: undefined,
      metrics: 30,
    });
    expect(log.save).toHaveBeenCalledWith(report);
  });

  it("deletes due accounts daily and does the rest once a week", async () => {
    process.env.CRON_SECRET = "a-long-cron-secret";
    let saved: any = null;
    const count = { accounts: 0, trash: 0, prices: 0 };
    const add = (name: keyof typeof count) => async () => ++count[name];
    const log = new MaintenanceLog(
      {
        findOne: async () => saved,
        save: async (row: unknown) => (saved = row),
      } as never,
      { forgetOld: async () => 0 } as never,
      { maintain: async () => 0 } as never,
      { monthly: add("prices") } as never,
    );
    const controller = new MaintenanceController(
      { runDue: add("accounts") } as never,
      { eraseExpired: async () => 0 } as never,
      { forgetOld: async () => 0 } as never,
      { forgetOld: async () => 0 } as never,
      { purgeExpired: add("trash") } as never,
      { drainTitleQueue: async () => undefined } as never,
      log,
    );
    const start = Date.UTC(2027, 0, 1, 4, 30);
    jest.useFakeTimers({ now: start });
    try {
      for (let day = 0; day < 15; day++) {
        jest.setSystemTime(start + day * 86_400_000 + (day % 2) * 1_800_000);
        await controller.run("Bearer a-long-cron-secret");
      }
      expect(count).toEqual({ accounts: 15, trash: 3, prices: 3 });
      saved.value.trash = "failed";
      jest.setSystemTime(start + 15 * 86_400_000);
      await controller.run("Bearer a-long-cron-secret");
      expect(count.trash).toBe(4);
      expect(saved.value.trash).toBe(4);
    } finally {
      jest.useRealTimers();
    }
  });

  it("does every step even when one fails", async () => {
    process.env.CRON_SECRET = "a-long-cron-secret";
    const { controller } = setup();
    expect(await controller.run("Bearer a-long-cron-secret")).toEqual({
      accounts: 2,
      invoices: "failed",
      audit: 5,
      notifications: 3,
      trash: 1,
      titles: undefined,
    });
  });
});
