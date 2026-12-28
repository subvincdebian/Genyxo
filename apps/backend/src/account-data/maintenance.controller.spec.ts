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

  it("does every step even when one fails", async () => {
    process.env.CRON_SECRET = "a-long-cron-secret";
    const { controller } = setup();
    expect(await controller.run("Bearer a-long-cron-secret")).toEqual({
      accounts: 2,
      invoices: "failed",
      audit: 5,
    });
  });
});
