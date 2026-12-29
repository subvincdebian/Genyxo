import type { StaffActor } from "../staff/staff.guard";
import { AdminService } from "./admin.service";

const actor = (role: StaffActor["role"], userId = 9): StaffActor => ({
  userId,
  role,
  sessionId: "session",
  accessVersion: 1,
  ipAddress: null,
  userAgent: null,
});

function setup({ given = 0, staff = false } = {}) {
  const manager = {
    findOne: jest.fn(async () => ({ id: 5, credits: 10 })),
    increment: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(async () => ({ affected: 1 })),
    exists: jest.fn(async () => staff),
    transaction: async (work: (inner: unknown) => unknown) => work(manager),
  };
  const audit = { record: jest.fn(async () => undefined) };
  const accounts = { endAllSessions: jest.fn(async () => undefined) };
  const gateway = { revokeSessions: jest.fn() };
  const service = new AdminService(
    { manager } as never,
    { sum: async () => given } as never,
    { notify: async () => undefined } as never,
    gateway as never,
    {
      lock: async () => async () => undefined,
      invalidate: async () => undefined,
    } as never,
    audit as never,
    accounts as never,
    {} as never,
  );
  return { service, manager, audit, accounts, gateway };
}

describe("AdminService", () => {
  it("adds credits, writes them down and records who did it", async () => {
    const { service, manager, audit } = setup();
    expect(await service.giveCredits(actor("admin"), 5, 700)).toEqual({
      id: 5,
      credits: 710,
    });
    expect(manager.insert).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 9, userId: 5 }),
    );
  });

  it("holds the support role to 500 credits a gift and 2,000 a day", async () => {
    const { service } = setup({ given: 1_600 });
    await expect(service.giveCredits(actor("support"), 5, 501)).rejects.toThrow(
      "500 credits at a time",
    );
    await expect(service.giveCredits(actor("support"), 5, 401)).rejects.toThrow(
      "2000 credits a day",
    );
    await expect(
      service.giveCredits(actor("support"), 5, 400),
    ).resolves.toBeTruthy();
    await expect(service.giveCredits(actor("support"), 9, 1)).rejects.toThrow(
      "yourself",
    );
  });

  it("ends every session of a blocked person", async () => {
    const { service, accounts, gateway } = setup();
    await service.block(actor("admin"), 5);
    expect(accounts.endAllSessions).toHaveBeenCalledWith(5);
    expect(gateway.revokeSessions).toHaveBeenCalledWith(5);
  });

  it("does not block somebody from the team", async () => {
    const { service, accounts } = setup({ staff: true });
    await expect(service.block(actor("admin"), 5)).rejects.toThrow("team");
    expect(accounts.endAllSessions).not.toHaveBeenCalled();
  });
});
