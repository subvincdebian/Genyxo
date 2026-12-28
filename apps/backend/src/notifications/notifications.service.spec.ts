import type { FindOperator, Repository } from "typeorm";
import type { Notification } from "./notification.entity";
import { NotificationsService } from "./notifications.service";
import { UnreadCountService } from "./unread-count.service";

function setup() {
  const rows: Record<string, any>[] = [];
  const repo = {
    manager: { query: jest.fn(async () => []) },
    create: (row: object) => row,
    save: async (row: object) => {
      const saved = {
        id: rows.length + 1,
        isRead: false,
        createdAt: new Date(),
        ...row,
      };
      rows.push(saved);
      return saved;
    },
    count: async ({ where }: any) =>
      rows.filter((row) => row.userId === where.userId && !row.isRead).length,
    find: jest.fn(async () => rows),
    delete: jest.fn(async (where: any) => ({
      affected: where.id && where.userId !== 1 ? 0 : 1,
    })),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const gateway = {
    sendNotificationToUser: jest.fn(),
    sendUnreadCount: jest.fn(),
  };
  const typed = repo as unknown as Repository<Notification>;
  const service = new NotificationsService(
    typed,
    gateway as never,
    new UnreadCountService(typed),
  );
  return { rows, repo, gateway, service };
}

describe("NotificationsService", () => {
  it("keeps the link and category and counts two at once correctly", async () => {
    const f = setup();
    await Promise.all(
      ["one", "two"].map((title) =>
        f.service.notify(1, {
          category: "billing",
          title,
          message: "m",
          link: "/profile#billing",
        }),
      ),
    );
    expect(f.rows).toEqual([
      expect.objectContaining({
        link: "/profile#billing",
        category: "billing",
      }),
      expect.objectContaining({
        link: "/profile#billing",
        category: "billing",
      }),
    ]);
    expect(f.gateway.sendUnreadCount).toHaveBeenLastCalledWith(1, 2);
  });

  it("stores only links inside the site", async () => {
    const f = setup();
    for (const link of ["https://example.test/x", "//example.test"])
      await f.service.notify(1, {
        category: "support",
        title: "t",
        message: "m",
        link,
      });
    expect(f.rows.map((row) => row.link)).toEqual([null, null]);
  });

  it("reads the next page after a known notification", async () => {
    const f = setup();
    await f.service.getUserNotifications(1, {
      before: 40,
      limit: 20,
      category: "billing",
    });
    const [options] = f.repo.find.mock.calls[0] as unknown as [any];
    expect(options).toMatchObject({
      take: 20,
      order: { id: "DESC" },
      where: { userId: 1, category: "billing" },
    });
    expect((options.where.id as FindOperator<number>).value).toBe(40);
  });

  it("deletes only the caller's notifications and forgets old ones", async () => {
    const f = setup();
    await f.service.remove(4, 1);
    expect(f.repo.delete).toHaveBeenLastCalledWith({ id: 4, userId: 1 });
    await expect(f.service.remove(4, 2)).rejects.toThrow("not found");
    const now = new Date("2026-12-28T00:00:00Z");
    await f.service.forgetOld(now);
    const [{ createdAt }] = f.repo.delete.mock.calls.at(-1) as [any];
    expect(createdAt.value).toEqual(new Date("2026-07-01T00:00:00Z"));
  });
});
