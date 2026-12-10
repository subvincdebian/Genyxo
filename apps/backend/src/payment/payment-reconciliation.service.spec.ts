import { Logger } from "@nestjs/common";
import { TransactionStatus } from "../transactions/transaction.entity";
import {
  PaymentReconciliationService,
  furthestPayment,
  recheckAfter,
} from "./payment-reconciliation.service";
import {
  PaymentEventOutcome,
  PaymentEventSource,
} from "./payment-event.entity";

const MINUTE = 60_000;

describe("PaymentReconciliationService", () => {
  let candidates: Record<string, unknown>[];
  let lockFree: boolean;
  let warn: jest.SpyInstance;
  const runner = {
    connect: jest.fn(),
    release: jest.fn(),
    query: jest.fn(async (sql: string) => {
      if (sql.startsWith("SELECT GET_LOCK")) return [{ ok: lockFree ? 1 : 0 }];
      return [];
    }),
  };
  const builder: Record<string, jest.Mock> = {};
  for (const name of ["select", "where", "andWhere", "orderBy", "limit"])
    builder[name] = jest.fn(() => builder);
  builder.getMany = jest.fn(async () => candidates);
  const transactions = {
    createQueryBuilder: jest.fn(() => builder),
    update: jest.fn(),
  };
  const dataSource = { createQueryRunner: jest.fn(() => runner) };
  const client = {
    configured: jest.fn(() => true),
    canListPayments: jest.fn(() => true),
    getPayment: jest.fn(),
    listInvoicePayments: jest.fn(),
  };
  const payments = {
    applyProviderUpdate: jest.fn(),
    recordEvent: jest.fn(),
  };
  const config = { get: jest.fn() };
  const alerts = { alert: jest.fn() };
  const service = new PaymentReconciliationService(
    transactions as never,
    dataSource as never,
    client as never,
    payments as never,
    config as never,
    alerts as never,
  );
  const order = (extra: Record<string, unknown> = {}) => ({
    id: 21,
    status: TransactionStatus.WAITING,
    createdAt: new Date(Date.now() - 30 * MINUTE),
    checkedAt: null,
    externalId: "5001",
    paymentId: null,
    amount: 9.99,
    ...extra,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    lockFree = true;
    candidates = [];
    client.configured.mockReturnValue(true);
    client.canListPayments.mockReturnValue(true);
    payments.applyProviderUpdate.mockResolvedValue({
      outcome: PaymentEventOutcome.APPLIED,
      statusAfter: TransactionStatus.APPROVED,
    });
    warn = jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  });

  it("does nothing while another instance holds the lock", async () => {
    lockFree = false;
    candidates = [order()];
    await expect(service.run("timer")).resolves.toEqual(
      expect.objectContaining({ ran: false, checked: 0 }),
    );
    expect(client.getPayment).not.toHaveBeenCalled();
    expect(runner.release).toHaveBeenCalled();
  });

  it("credits a paid order whose IPN was missed, through the IPN rules", async () => {
    candidates = [order({ paymentId: "91" })];
    client.getPayment.mockResolvedValue({
      payment_id: 91,
      invoice_id: 5001,
      payment_status: "finished",
      price_amount: 9.99,
      price_currency: "usd",
      order_id: null,
    });
    const summary = await service.run("cron");
    expect(summary).toEqual(
      expect.objectContaining({
        ran: true,
        checked: 1,
        applied: 1,
        credited: 1,
        errors: 0,
      }),
    );
    expect(client.getPayment).toHaveBeenCalledWith("91");
    expect(payments.applyProviderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ order_id: "21", payment_status: "finished" }),
      expect.objectContaining({
        source: PaymentEventSource.RECONCILE,
        signatureValid: null,
        expectedOrderId: 21,
        quiet: true,
      }),
    );
    expect(transactions.update).toHaveBeenCalledWith(21, {
      checkedAt: expect.any(Date),
    });
    expect(runner.query).toHaveBeenCalledWith(
      "SELECT RELEASE_LOCK(?)",
      expect.any(Array),
    );
    expect(alerts.alert).toHaveBeenCalledWith(
      expect.objectContaining({ key: "ipn-missed:21", severity: "warning" }),
    );
  });

  it("finds orders with no IPN at all through their invoice and takes the furthest payment", async () => {
    candidates = [order()];
    client.listInvoicePayments.mockResolvedValue([
      { payment_id: 1, invoice_id: 5001, payment_status: "expired" },
      { payment_id: 2, invoice_id: 5001, payment_status: "confirming" },
      { payment_id: 3, invoice_id: 7777, payment_status: "finished" },
    ]);
    payments.applyProviderUpdate.mockResolvedValue({
      outcome: PaymentEventOutcome.APPLIED,
      statusAfter: TransactionStatus.CONFIRMING,
    });
    const summary = await service.run("timer");
    expect(client.listInvoicePayments).toHaveBeenCalledWith("5001");
    // Another invoice's finished payment is ignored.
    expect(payments.applyProviderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ payment_id: 2, payment_status: "confirming" }),
      expect.anything(),
    );
    expect(summary).toEqual(
      expect.objectContaining({ applied: 1, credited: 0 }),
    );
  });

  it("skips invoice lookups without dashboard credentials and says so once", async () => {
    client.canListPayments.mockReturnValue(false);
    candidates = [order(), order({ id: 22 })];
    const summary = await service.run("timer");
    expect(summary.skippedNoCredentials).toBe(2);
    expect(client.listInvoicePayments).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("backs off orders it asked about recently", async () => {
    candidates = [
      order({ paymentId: "91", checkedAt: new Date(Date.now() - MINUTE) }),
      order({
        id: 22,
        paymentId: "92",
        checkedAt: new Date(Date.now() - 5 * MINUTE),
      }),
    ];
    client.getPayment.mockResolvedValue(null);
    await service.run("timer");
    expect(client.getPayment).toHaveBeenCalledTimes(1);
    expect(client.getPayment).toHaveBeenCalledWith("92");
  });

  it("records an API failure, keeps going and still releases the lock", async () => {
    candidates = [
      order({ paymentId: "91" }),
      order({ id: 22, paymentId: "92" }),
    ];
    client.getPayment
      .mockRejectedValueOnce(new Error("503"))
      .mockResolvedValueOnce({
        payment_id: 92,
        invoice_id: 5001,
        payment_status: "waiting",
      });
    payments.applyProviderUpdate.mockResolvedValue({
      outcome: PaymentEventOutcome.UNCHANGED,
      statusAfter: TransactionStatus.WAITING,
    });
    const summary = await service.run("timer");
    expect(summary).toEqual(expect.objectContaining({ checked: 2, errors: 1 }));
    expect(payments.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        source: PaymentEventSource.RECONCILE,
        outcome: PaymentEventOutcome.ERROR,
        orderId: 21,
      }),
    );
    expect(transactions.update).toHaveBeenCalledTimes(2);
    expect(runner.query).toHaveBeenCalledWith(
      "SELECT RELEASE_LOCK(?)",
      expect.any(Array),
    );
  });

  it("never applies a snapshot that is not provably about the order", async () => {
    candidates = [order({ paymentId: "91" })];
    client.getPayment.mockResolvedValue({
      payment_id: 55,
      invoice_id: 9999,
      payment_status: "finished",
    });
    await service.run("timer");
    expect(payments.applyProviderUpdate).not.toHaveBeenCalled();
  });

  it("checks young orders often, old ones and declined ones rarely", () => {
    const now = Date.now();
    const at = (minutesAgo: number, status = TransactionStatus.WAITING) => ({
      status,
      createdAt: new Date(now - minutesAgo * MINUTE),
    });
    expect(recheckAfter(at(10), now)).toBe(2 * MINUTE);
    expect(recheckAfter(at(120), now)).toBe(10 * MINUTE);
    expect(recheckAfter(at(3000), now)).toBe(60 * MINUTE);
    expect(recheckAfter(at(10, TransactionStatus.DECLINED), now)).toBe(
      360 * MINUTE,
    );
    expect(
      furthestPayment([
        { payment_status: "waiting" },
        { payment_status: "partially_paid" },
        { payment_status: "failed" },
      ])?.payment_status,
    ).toBe("partially_paid");
  });
});
