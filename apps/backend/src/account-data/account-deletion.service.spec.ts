import type { OwnerProof } from "./owner-proof.service";
import type { DataSource } from "typeorm";
import type { IntegrationsService } from "../integrations/integrations.service";
import type { InvoicesService } from "../invoices/invoices.service";
import type { NotificationsGateway } from "../notifications/notifications.gateway";
import type { NotificationsService } from "../notifications/notifications.service";
import { Role } from "../users/role.enum";
import type { UsersService } from "../users/users.service";
import { AccountDeletionService, PAUSE_DAYS } from "./account-deletion.service";
import { dayStart, reportRange } from "./usage-report";

const DAY = 86_400_000;
const now = new Date("2026-12-25T10:00:00.000Z");

function setup(role: Role = Role.USER) {
  let row: { userId: number; data: Record<string, string> } | null = null;
  const records = {
    findOne: jest.fn(() => Promise.resolve(row)),
    find: jest.fn(({ where }: { where: { kind?: string } }) =>
      Promise.resolve(where.kind && row ? [row] : []),
    ),
    upsert: jest.fn((value: NonNullable<typeof row>) => {
      row = value;
      return Promise.resolve();
    }),
    delete: jest.fn(() => {
      const affected = row ? 1 : 0;
      row = null;
      return Promise.resolve({ affected });
    }),
  };
  const transaction = jest.fn().mockRejectedValue(new Error("down"));
  const source = {
    manager: { getRepository: () => records },
    getRepository: () => records,
    transaction,
  };
  const users = {
    findOneById: jest
      .fn()
      .mockResolvedValue({ id: 7, email: "Person@example.test", role }),
    invalidateUserCache: jest.fn(),
  };
  const notify = jest.fn().mockResolvedValue({});
  const revokeSessions = jest.fn();
  const invoices = {
    issueMissing: jest.fn().mockResolvedValue(undefined),
    forgetContacts: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AccountDeletionService(
    source as unknown as DataSource,
    users as unknown as UsersService,
    { notify } as unknown as NotificationsService,
    { revokeSessions } as unknown as NotificationsGateway,
    { disconnect: jest.fn() } as unknown as IntegrationsService,
    invoices as unknown as InvoicesService,
    {} as unknown as OwnerProof,
  );
  return { service, records, transaction, notify, revokeSessions, invoices };
}

describe("account deletion", () => {
  it("asks for the account email and keeps administrators", async () => {
    const { service, records } = setup();
    await expect(service.request(7, "other@example.test")).rejects.toThrow(
      "does not match",
    );
    await expect(service.request(7, undefined)).rejects.toThrow(
      "does not match",
    );
    expect(records.upsert).not.toHaveBeenCalled();
    await expect(
      setup(Role.ADMIN).service.request(7, "person@example.test"),
    ).rejects.toThrow("administrator");
  });

  it("waits 14 days, keeps the first date and can be cancelled", async () => {
    const { service, transaction, notify } = setup();
    const first = await service.request(7, " person@example.test ", now);
    expect(first).toEqual({
      pending: true,
      requestedAt: now.toISOString(),
      dueAt: new Date(now.getTime() + PAUSE_DAYS * DAY).toISOString(),
      days: 14,
    });
    const again = await service.request(
      7,
      "person@example.test",
      new Date(now.getTime() + DAY),
    );
    expect(again.dueAt).toBe(first.dueAt);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(
      await service.runDue(new Date(now.getTime() + PAUSE_DAYS * DAY - 1)),
    ).toBe(0);
    expect(transaction).not.toHaveBeenCalled();
    expect((await service.cancel(7)).pending).toBe(false);
    await service.cancel(7);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("keeps the request when the deletion fails, so it is repeated", async () => {
    const { service, transaction, revokeSessions } = setup();
    await service.request(7, "person@example.test", now);
    const later = new Date(now.getTime() + PAUSE_DAYS * DAY);
    expect(await service.runDue(later)).toBe(0);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(revokeSessions).not.toHaveBeenCalled();
    expect((await service.status(7)).pending).toBe(true);
  });
});

describe("invoices of a deleted account", () => {
  it("does not start the deletion until every paid purchase has an invoice", async () => {
    const { service, transaction, invoices } = setup();
    await service.request(7, "person@example.test", now);
    invoices.issueMissing.mockRejectedValueOnce(new Error("down"));
    const later = new Date(now.getTime() + PAUSE_DAYS * DAY);
    expect(await service.runDue(later)).toBe(0);
    expect(transaction).not.toHaveBeenCalled();
    await service.runDue(later);
    expect(invoices.issueMissing).toHaveBeenLastCalledWith(7);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});

describe("usage period", () => {
  it("counts whole days and the same length before them", () => {
    const range = reportRange("2026-03-01", "2026-03-31");
    expect(range.days).toBe(31);
    expect(range.end.toISOString()).toBe("2026-04-01T00:00:00.000Z");
    expect(range.before.toISOString()).toBe("2026-01-29T00:00:00.000Z");
  });
  it("refuses impossible dates and long periods", () => {
    expect(() => dayStart("2026-02-30")).toThrow("Invalid date");
    expect(() => reportRange("2026-02-02", "2026-02-01")).toThrow("period");
    expect(() => reportRange("2024-01-01", "2026-01-01")).toThrow("period");
  });
});
