import { SupportService } from "./support.service";
import { readSupportFiles } from "./support-files";
import { TicketStatus } from "./support.entity";
import type { StaffActor } from "../staff/staff.guard";

const png = Buffer.concat([
  Buffer.from("89504e470d0a1a0a", "hex"),
  Buffer.alloc(20),
]).toString("base64");

const staff: StaffActor = {
  userId: 2,
  role: "support",
  sessionId: "s",
  accessVersion: 1,
  ipAddress: null,
  userAgent: null,
};

function setup({ status = TicketStatus.OPEN, open = 0 } = {}) {
  const ticket = {
    id: 4,
    userId: 7,
    subject: "Payment",
    status,
    assigneeId: null as number | null,
    user: { id: 7, email: "person@example.test", name: "Person" },
  };
  const written: { author: string; body: string; ticketId: number }[] = [];
  const manager = {
    create: (_entity: unknown, value: object) => value,
    save: async (value: (typeof written)[number]) => {
      written.push(value);
      return { ...value, id: written.length };
    },
    insert: jest.fn(async () => undefined),
    update: async (_entity: unknown, _id: number, values: object) =>
      void Object.assign(ticket, values),
    find: async () => [],
    transaction: async (work: (inner: unknown) => unknown) => work(manager),
  };
  const email = { sendSupportReply: jest.fn(async () => undefined) };
  const notifications = {
    notify: jest.fn(async () => undefined),
    wantsEmail: async () => true,
  };
  const audit = { record: jest.fn(async () => undefined) };
  const quota = { reserve: jest.fn(async () => undefined) };
  const service = new SupportService(
    {
      manager,
      count: async () => open,
      findOne: async ({ where }: { where: { id: number; userId?: number } }) =>
        where.id === 4 &&
        (where.userId === undefined || where.userId === ticket.userId)
          ? { ...ticket }
          : null,
      update: async (
        where: { status: TicketStatus | { value: TicketStatus } },
        values: object,
      ) => {
        const matches =
          typeof where.status === "object"
            ? ticket.status !== where.status.value
            : ticket.status === where.status;
        if (matches) Object.assign(ticket, values);
        return { affected: matches ? 1 : 0 };
      },
    } as never,
    { find: async () => written } as never,
    { find: async () => [] } as never,
    notifications as never,
    email as never,
    audit as never,
    quota as never,
  );
  return { service, ticket, written, manager, email, notifications, quota };
}

describe("Support conversation", () => {
  it("takes many answers from both sides", async () => {
    const { service, ticket, written, email } = setup();
    await service.answer(staff, 4, "First", false);
    expect(ticket.status).toBe(TicketStatus.IN_PROGRESS);
    expect(ticket.assigneeId).toBe(2);
    await service.reply(7, 4, "More details");
    expect(ticket.status).toBe(TicketStatus.OPEN);
    await service.answer(staff, 4, "Second", true);
    expect(ticket.status).toBe(TicketStatus.CLOSED);
    expect(written.map((row) => `${row.author}: ${row.body}`)).toEqual([
      "staff: First",
      "user: More details",
      "staff: Second",
    ]);
    expect(email.sendSupportReply).toHaveBeenCalledTimes(2);
  });

  it("opens a closed request again when the person writes", async () => {
    const { service, ticket } = setup({ status: TicketStatus.CLOSED });
    await service.reply(7, 4, "It came back");
    expect(ticket.status).toBe(TicketStatus.OPEN);
  });

  it("closes and opens on request, once", async () => {
    const { service, ticket } = setup();
    await service.setOpen(7, 4, false);
    expect(ticket.status).toBe(TicketStatus.CLOSED);
    await expect(service.setOpen(7, 4, false)).rejects.toThrow("closed");
    await service.setOpen(7, 4, true);
    expect(ticket.status).toBe(TicketStatus.OPEN);
  });

  it("keeps one person's requests away from another", async () => {
    const { service, written } = setup();
    await expect(service.reply(8, 4, "Hello")).rejects.toThrow("not found");
    await expect(service.conversation(8, 4)).rejects.toThrow("not found");
    expect(written).toHaveLength(0);
  });

  it("keeps to ten open requests when one is opened again", async () => {
    const { service } = setup({ status: TicketStatus.CLOSED, open: 10 });
    await expect(service.setOpen(7, 4, true)).rejects.toThrow("10 open");
    await expect(service.reply(7, 4, "Hi")).rejects.toThrow("10 open");
  });

  it("never tells the person who on the team answered", async () => {
    const { service } = setup();
    await service.answer(staff, 4, "Hello", false);
    const { messages } = await service.conversation(7, 4);
    expect(JSON.stringify(messages)).not.toMatch(/authorId|authorName/);
  });

  it("counts attachments towards the storage limit", async () => {
    const { service, quota, manager } = setup();
    await service.reply(7, 4, "See the picture", [
      { name: "shot.png", data: png },
    ]);
    expect(quota.reserve).toHaveBeenCalledWith(7, 28);
    expect(manager.insert).toHaveBeenCalledTimes(1);
  });
});

describe("Support attachments", () => {
  it("names the type from the contents, not from the file name", () => {
    expect(readSupportFiles([{ name: "a.pdf", data: png }])[0].mimeType).toBe(
      "image/png",
    );
  });
  it("refuses unknown files and more than 1.4 MB", () => {
    expect(() =>
      readSupportFiles([{ name: "run.exe", data: "TVqQAAMAAAAEAAAA" }]),
    ).toThrow("Attach a picture");
    const large = Buffer.concat([
      Buffer.from(png, "base64"),
      Buffer.alloc(1_400_000),
    ]).toString("base64");
    expect(() => readSupportFiles([{ name: "a.png", data: large }])).toThrow(
      "1.4 MB",
    );
  });
});
