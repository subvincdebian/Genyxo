import { ConflictException, NotFoundException } from "@nestjs/common";
import { InvoicesService } from "./invoices.service";
import { Invoice } from "./invoice.entity";
import { keepUntil } from "./invoice-retention";
import { open, seal } from "../billing/field-crypto";
import {
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";

type Row = Partial<Invoice>;

/**
 * An in-memory stand-in for the two tables, with the same rules MySQL
 * enforces: unique transactionId and a counter that rolls back with a failed
 * transaction.
 */
function database() {
  const counters = new Map<string, number>();
  const invoices: Row[] = [];
  let failNextInsert = false;
  const transaction = jest.fn(async (work: (manager: unknown) => unknown) => {
    const before = new Map(counters);
    const manager = {
      query: jest.fn(async (sql: string, params: unknown[]) => {
        const series = String(params[params.length - 1]);
        if (sql.startsWith("INSERT IGNORE")) {
          if (!counters.has(String(params[0])))
            counters.set(String(params[0]), 0);
          return [];
        }
        if (sql.startsWith("SELECT lastNumber"))
          return [{ lastNumber: counters.get(series) ?? 0 }];
        if (sql.startsWith("UPDATE invoice_sequences")) {
          counters.set(series, Number(params[0]));
          return [];
        }
        throw new Error(`unexpected ${sql}`);
      }),
      create: (_entity: unknown, value: Row) => value,
      save: jest.fn(async (row: Row) => {
        if (failNextInsert) {
          failNextInsert = false;
          throw new Error("disk full");
        }
        if (invoices.some((item) => item.transactionId === row.transactionId))
          throw Object.assign(new Error("Duplicate entry"), {
            code: "ER_DUP_ENTRY",
          });
        const saved = { ...row, id: invoices.length + 1 };
        invoices.push(saved);
        return saved;
      }),
    };
    try {
      return await work(manager);
    } catch (error) {
      counters.clear();
      for (const [key, value] of before) counters.set(key, value);
      throw error;
    }
  });
  return {
    counters,
    invoices,
    transaction,
    failNextInsert: () => (failNextInsert = true),
    dataSource: {
      transaction,
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        if (sql.includes("FROM invoice_sequences"))
          return [...counters]
            .filter(([series]) => !params.length || series === params[0])
            .map(([series, lastNumber]) => ({ series, lastNumber }));
        return invoices
          .filter((row) => row.series === params[0])
          .map((row) => ({ sequence: row.sequence }));
      }),
    },
  };
}

function order(id: number, patch: Record<string, unknown> = {}) {
  return {
    id,
    userId: 7,
    packId: 2,
    amount: 9.99,
    creditsAmount: 2000,
    status: TransactionStatus.APPROVED,
    type: TransactionType.PURCHASE,
    description: "AI Explorer · crypto checkout",
    createdAt: new Date("2026-12-01T09:00:00Z"),
    ...patch,
  };
}

function setup(env: Record<string, string> = {}) {
  const db = database();
  const orders = new Map<number, ReturnType<typeof order>>();
  const invoices = {
    findOne: jest.fn(
      async ({ where }: { where: { transactionId: number } }) =>
        db.invoices.find((row) => row.transactionId === where.transactionId) ??
        null,
    ),
  };
  const history = {
    find: jest.fn().mockResolvedValue([]),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  Object.assign(invoices, history);
  const transactions = {
    findOne: jest.fn(
      async ({ where }: { where: { id: number; userId?: number } }) => {
        const found = orders.get(where.id);
        if (!found || (where.userId && found.userId !== where.userId))
          return null;
        return found;
      },
    ),
  };
  const users = {
    findOne: jest.fn().mockResolvedValue({
      id: 7,
      email: "buyer@example.test",
      name: "Buyer",
    }),
  };
  const billing = { details: jest.fn().mockResolvedValue({ details: null }) };
  const alerts = { alert: jest.fn() };
  const config = { get: (key: string) => env[key] };
  const service = new InvoicesService(
    invoices as never,
    transactions as never,
    users as never,
    db.dataSource as never,
    config as never,
    billing as never,
    alerts as never,
  );
  return {
    service,
    db,
    orders,
    billing,
    alerts,
    users,
    invoices: history,
  };
}

describe("buyer data after the account is gone", () => {
  const secret = process.env.JWT_SECRET;
  beforeAll(() => {
    process.env.JWT_SECRET = "test-secret-for-invoice-encryption";
  });
  afterAll(() => {
    process.env.JWT_SECRET = secret;
  });
  const company = {
    invoiceEmail: "bills@example.test",
    fullName: "Ana Buyer",
    companyName: "Example GmbH",
    country: "DE",
    line1: "Main 1",
    line2: "",
    city: "Berlin",
    region: "",
    postalCode: "10115",
    taxId: "DE123",
  };

  it("keeps the country and type, drops the email and leaves the tax details", async () => {
    const { service, orders, billing } = setup();
    billing.details.mockResolvedValue({ details: company });
    orders.set(40, order(40, { ipCountry: "AT" }));
    const invoice = await service.issue(40, null);
    expect(invoice).toMatchObject({
      buyerCountry: "DE",
      buyerType: "company",
      ipCountry: "AT",
    });
    const update = jest.fn();
    await service.forgetContacts(7, {
      find: jest.fn().mockResolvedValue([invoice]),
      update,
    } as never);
    const [, where, change] = update.mock.calls[0];
    expect(where).toEqual({ id: invoice.id });
    expect(open(change.buyer, "invoice:40")).toMatchObject({
      name: "Example GmbH",
      taxId: "DE123",
      email: null,
    });
  });

  it("does not leave the email in place of a name", async () => {
    const buyer = seal(
      { name: "a@b.test", lines: [], taxId: null, email: "a@b.test" },
      "invoice:41",
    );
    const update = jest.fn();
    await setup().service.forgetContacts(7, {
      find: jest.fn().mockResolvedValue([{ id: 1, transactionId: 41, buyer }]),
      update,
    } as never);
    expect(
      JSON.stringify(open(update.mock.calls[0][2].buyer, "invoice:41")),
    ).not.toContain("a@b.test");
  });

  it("keeps EU and unknown buyers ten years, others six", () => {
    const issuedAt = new Date("2026-05-01T00:00:00Z");
    const year = (buyerCountry: string | null, ipCountry: string | null) =>
      keepUntil({ issuedAt, buyerCountry, ipCountry }).toISOString();
    expect(year("DE", null)).toBe("2037-01-01T00:00:00.000Z");
    expect(year("UA", "PL")).toBe("2037-01-01T00:00:00.000Z");
    expect(year(null, "UA")).toBe("2037-01-01T00:00:00.000Z");
    expect(year("UA", "UA")).toBe("2033-01-01T00:00:00.000Z");
  });

  it("erases nothing until it is switched on, and never for a live account", async () => {
    const row = {
      id: 1,
      transactionId: 40,
      userId: 7,
      issuedAt: new Date("2026-05-01T00:00:00Z"),
      buyerCountry: "UA",
      ipCountry: null,
    };
    const later = new Date("2033-01-02T00:00:00Z");
    const off = setup();
    expect(await off.service.eraseExpired(later)).toBe(0);
    expect(off.invoices.find).not.toHaveBeenCalled();

    const on = setup({ INVOICE_BUYER_ERASURE: "true" });
    on.invoices.find.mockResolvedValue([row]);
    expect(await on.service.eraseExpired(later)).toBe(0);
    on.users.findOne.mockResolvedValue({
      id: 7,
      email: "deleted-7@deleted.invalid",
    });
    expect(await on.service.eraseExpired(new Date("2032-12-31"))).toBe(0);
    expect(await on.service.eraseExpired(later)).toBe(1);
    expect(on.invoices.update.mock.calls[0][1]).toMatchObject({
      buyerErasedAt: later,
    });
  });
});

describe("InvoicesService", () => {
  const secret = process.env.JWT_SECRET;
  beforeAll(() => {
    process.env.JWT_SECRET = "test-secret-for-invoice-encryption";
  });
  afterAll(() => {
    process.env.JWT_SECRET = secret;
  });

  it("numbers invoices one after another without gaps", async () => {
    const { service, db, orders } = setup();
    for (const id of [40, 41, 42]) orders.set(id, order(id));
    const year = new Date().getUTCFullYear();
    const issued: Invoice[] = [];
    for (const id of [40, 41, 42]) issued.push(await service.issue(id, null));
    expect(issued.map((item) => item.number)).toEqual([
      `GX-${year}-000001`,
      `GX-${year}-000002`,
      `GX-${year}-000003`,
    ]);
    expect(db.counters.get(`GX-${year}`)).toBe(3);
    await expect(service.audit()).resolves.toMatchObject({ ok: true });
  });

  it("issues one invoice per order and never burns a number on a repeat", async () => {
    const { service, db, orders } = setup();
    orders.set(40, order(40));
    const first = await service.issue(40, new Date());
    const again = await service.issue(40, new Date());
    expect(again.number).toBe(first.number);
    expect(db.invoices).toHaveLength(1);
    expect(db.counters.get(first.series)).toBe(1);
  });

  it("rolls the number back when the insert fails", async () => {
    const { service, db, orders } = setup();
    orders.set(40, order(40));
    orders.set(41, order(41));
    db.failNextInsert();
    await expect(service.issue(40, null)).rejects.toThrow("disk full");
    const next = await service.issue(41, null);
    expect(next.sequence).toBe(1);
  });

  it("keeps the other request's number when two race for one order", async () => {
    const { service, db, orders } = setup();
    orders.set(40, order(40));
    const winner = await service.issue(40, null);
    // A second request that missed the first lookup reaches the insert.
    jest
      .spyOn(service, "find")
      .mockResolvedValueOnce(null)
      .mockResolvedValue(winner);
    const loser = await service.issue(40, null);
    expect(loser.number).toBe(winner.number);
    expect(db.counters.get(winner.series)).toBe(1);
  });

  it("refuses orders that are not paid purchases", async () => {
    const { service, orders } = setup();
    orders.set(40, order(40, { status: TransactionStatus.PENDING }));
    orders.set(41, order(41, { type: TransactionType.SPEND }));
    await expect(service.issue(40, null)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.issue(41, null)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("freezes the company buyer from the billing profile, encrypted", async () => {
    const { service, orders, billing } = setup({
      INVOICE_SELLER_NAME: "Genyxo Ltd",
      INVOICE_SELLER_ADDRESS: "1 Example Street | 10115 Berlin | Germany",
      INVOICE_SELLER_TAX_ID: "DE123456789",
      INVOICE_TAX_NOTE: "Reverse charge.",
    });
    billing.details.mockResolvedValue({
      details: {
        invoiceEmail: "ap@acme.test",
        fullName: "Olena Kovalenko",
        companyName: "Acme GmbH",
        country: "DE",
        line1: "Hauptstraße 5",
        line2: "",
        city: "München",
        region: "",
        postalCode: "80331",
        taxId: "DE999999999",
      },
    });
    orders.set(40, order(40));
    const invoice = await service.issue(40, new Date());
    expect(invoice.buyer).not.toContain("Acme");
    expect(open(invoice.buyer, "invoice:40")).toEqual({
      name: "Acme GmbH",
      contact: "Olena Kovalenko",
      lines: ["Hauptstraße 5", "80331 München", "Germany"],
      taxId: "DE999999999",
      email: "ap@acme.test",
    });
    expect(() => open(invoice.buyer, "invoice:41")).toThrow();
    expect(JSON.parse(invoice.seller)).toMatchObject({
      name: "Genyxo Ltd",
      lines: ["1 Example Street", "10115 Berlin", "Germany"],
      taxId: "DE123456789",
    });
    expect(invoice).toMatchObject({
      total: 9.99,
      subtotal: 9.99,
      tax: 0,
      credits: 2000,
      description: "AI Explorer: 2,000 credits",
      taxNote: "Reverse charge.",
    });
  });

  it("renders a PDF only for the owner's paid purchase", async () => {
    const { service, orders } = setup();
    orders.set(40, order(40));
    orders.set(41, order(41, { status: TransactionStatus.PENDING }));
    const { invoice, pdf } = await service.pdfFor(7, 40);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
    expect(invoice.paidAt).toBeNull();
    await expect(service.pdfFor(8, 40)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.pdfFor(7, 41)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("alerts instead of throwing when an invoice cannot be issued", async () => {
    const { service, alerts } = setup();
    await expect(service.issueAfterPayment(99)).resolves.toBeNull();
    expect(alerts.alert).toHaveBeenCalledWith(
      expect.objectContaining({ key: "invoice-issue", severity: "critical" }),
    );
  });
});
