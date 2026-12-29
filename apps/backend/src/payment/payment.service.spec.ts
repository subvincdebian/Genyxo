import { RedisCacheService } from "../common/redis-cache.service";
import { Test } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { ConfigService } from "@nestjs/config";
import { Logger } from "@nestjs/common";
import { createHmac } from "node:crypto";
import axios from "axios";
import { Not } from "typeorm";
import { PaymentService } from "./payment.service";
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";
import { UsersService } from "../users/users.service";
import { NotificationsService } from "../notifications/notifications.service";
import { AuditService } from "../audit/audit.service";
import { EmailService } from "../email/email.service";
import { BillingService } from "../billing/billing.service";
import { AlertsService } from "../alerts/alerts.service";
import { InvoicesService } from "../invoices/invoices.service";
import {
  PaymentEvent,
  PaymentEventOutcome,
  PaymentEventSource,
} from "./payment-event.entity";

describe("PaymentService invoice and IPN contracts", () => {
  let service: PaymentService;
  let status: TransactionStatus;
  const originalFrontend = process.env.FRONTEND_URL;
  const originalApi = process.env.NOWPAYMENTS_API_URL;
  const secret = "isolated-test-ipn-secret";
  const repo = {
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
    manager: {
      transaction: jest.fn(),
      findOne: jest.fn(),
    },
  };
  let lockFree = true;
  const release = jest.fn(async () => undefined);
  const lock = jest.fn(async () => (lockFree ? release : null));
  const manager = {
    decrement: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    increment: jest.fn(),
  };
  const users = {
    invalidateUserCache: jest.fn(),
    processReferralBonus: jest.fn(),
  };
  const notifications = { create: jest.fn(), notify: jest.fn() };
  const email = { sendPurchaseReceipt: jest.fn() };
  const billing = { details: jest.fn() };
  const alerts = { alert: jest.fn() };
  const invoice = {
    number: "GX-2026-000001",
    paidAt: new Date("2026-12-03T10:00:00Z"),
  };
  const invoices = {
    issueAfterPayment: jest.fn(),
    render: jest.fn(),
  };
  const events = {
    create: jest.fn((value) => value),
    save: jest.fn(),
    find: jest.fn(),
  };
  const recorded = () =>
    events.save.mock.calls.map(([event]) => event as Partial<PaymentEvent>);
  const payload = {
    payment_status: "finished",
    order_id: "21",
    payment_id: 91,
    invoice_id: 5001,
    price_currency: "usd",
    price_amount: 9.99,
  };
  const stored = {
    id: 21,
    amount: 9.99,
    provider: "NOWPAYMENTS",
    type: "PURCHASE",
    externalId: "5001",
    userId: 7,
  };
  function signature(body: Record<string, unknown>) {
    // Independent flat provider fixture, not the service's signing helper.
    return createHmac("sha512", secret)
      .update(JSON.stringify(body, Object.keys(body).sort()))
      .digest("hex");
  }
  function send(body = payload) {
    return service.handleWebhook(
      { "x-nowpayments-sig": signature(body) },
      body,
    );
  }
  beforeEach(async () => {
    jest.clearAllMocks();
    status = TransactionStatus.PENDING;
    process.env.FRONTEND_URL = "http://localhost:3001";
    process.env.NOWPAYMENTS_API_URL = "https://payments.example.test/invoice";
    lockFree = true;
    repo.find.mockResolvedValue([]);
    repo.count.mockResolvedValue(0);
    repo.create.mockImplementation((value) => value);
    repo.save.mockImplementation((value) => ({ ...value, id: 21 }));
    repo.findOne.mockImplementation(async () => ({ ...stored, status }));
    repo.update.mockImplementation(async (where, change) => {
      if (typeof where === "number" || status !== TransactionStatus.APPROVED) {
        status = change.status || status;
        return { affected: 1 };
      }
      return { affected: 0 };
    });
    manager.findOne.mockImplementation(async () => ({
      id: 21,
      status,
      type: TransactionType.PURCHASE,
      userId: 7,
      creditsAmount: 2000,
      packId: 2,
      amount: 9.99,
      description: "AI Explorer · crypto checkout",
      user: { id: 7, email: "buyer@example.test", name: "Buyer" },
    }));
    email.sendPurchaseReceipt.mockResolvedValue(true);
    invoices.issueAfterPayment.mockResolvedValue(invoice);
    invoices.render.mockResolvedValue(Buffer.from("%PDF-1.7"));
    billing.details.mockResolvedValue({ details: null });
    manager.update.mockImplementation(async (_entity, _id, change) => {
      status = change.status;
    });
    manager.increment.mockResolvedValue({ affected: 1 });
    repo.manager.transaction.mockImplementation((callback) =>
      callback(manager),
    );
    const config: Record<string, string> = {
      NOWPAYMENTS_API_KEY: "isolated-test-api-key",
      NOWPAYMENTS_IPN_SECRET: secret,
      NOWPAYMENTS_IPN_URL: "https://api.example.test/payment/webhook",
    };
    const module = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(Transaction), useValue: repo },
        { provide: getRepositoryToken(PaymentEvent), useValue: events },
        { provide: UsersService, useValue: users },
        { provide: NotificationsService, useValue: notifications },
        {
          provide: ConfigService,
          useValue: { get: (key: string) => config[key] },
        },
        { provide: AuditService, useValue: { record: jest.fn() } },
        { provide: EmailService, useValue: email },
        { provide: BillingService, useValue: billing },
        { provide: AlertsService, useValue: alerts },
        { provide: InvoicesService, useValue: invoices },
        {
          provide: RedisCacheService,
          useValue: { lock },
        },
      ],
    }).compile();
    service = module.get(PaymentService);
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    if (originalFrontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = originalFrontend;
    if (originalApi === undefined) delete process.env.NOWPAYMENTS_API_URL;
    else process.env.NOWPAYMENTS_API_URL = originalApi;
  });
  it("creates the selected pack with Next returns and a separate backend IPN URL", async () => {
    const post = jest.spyOn(axios, "post").mockResolvedValue({
      data: {
        id: 91,
        invoice_url: "https://payments.example.test/checkout/91",
      },
    });
    await expect(service.createPayment(7, 2)).resolves.toEqual({
      url: "https://payments.example.test/checkout/91",
      orderId: 21,
    });
    expect(post).toHaveBeenCalledWith(
      "https://payments.example.test/invoice",
      expect.objectContaining({
        price_amount: 9.99,
        price_currency: "usd",
        order_id: "21",
        success_url:
          "http://localhost:3001/checkout?status=success&pack=2&order=21",
        cancel_url:
          "http://localhost:3001/checkout?status=cancel&pack=2&order=21",
        ipn_callback_url: "https://api.example.test/payment/webhook",
      }),
      expect.objectContaining({ timeout: 15000 }),
    );
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, packId: 2, creditsAmount: 2000 }),
    );
    expect(repo.update).toHaveBeenCalledWith(21, {
      externalId: "91",
      invoiceUrl: "https://payments.example.test/checkout/91",
    });
  });
  it("offers card checkout only after the on-ramp is enabled", async () => {
    const post = jest.spyOn(axios, "post");
    expect(service.methods()).toEqual({
      crypto: true,
      card: false,
      provider: "NOWPAYMENTS",
    });
    await expect(service.createPayment(7, 2, "card")).rejects.toThrow(
      "Card payments are not available yet",
    );
    expect(repo.save).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
  it("rejects an unknown pack before database or provider writes", async () => {
    const post = jest.spyOn(axios, "post");
    await expect(service.createPayment(7, 999)).rejects.toThrow(
      "Package not found",
    );
    expect(repo.save).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
  it("returns a gateway error without claiming success", async () => {
    jest
      .spyOn(axios, "post")
      .mockRejectedValue(new Error("Provider unavailable"));
    await expect(service.createPayment(7, 2)).rejects.toThrow(
      "Payment gateway error",
    );
    expect(manager.increment).not.toHaveBeenCalled();
    // The order that never got an invoice is closed, not left "pending".
    expect(repo.update).toHaveBeenCalledWith(21, {
      status: TransactionStatus.DECLINED,
    });
    expect(lock).toHaveBeenCalledWith("buy:7", 30_000, 10_000);
    expect(release).toHaveBeenCalledTimes(1);
  });
  it("hands back the buyer's open invoice for the same pack instead of a new one", async () => {
    const post = jest.spyOn(axios, "post");
    repo.find.mockResolvedValue([
      {
        id: 30,
        invoiceUrl: "https://payments.example.test/checkout/card",
        description: "AI Explorer · card checkout",
      },
      {
        id: 29,
        invoiceUrl: "https://payments.example.test/checkout/29",
        description: "AI Explorer · crypto checkout",
      },
    ]);
    await expect(service.createPayment(7, 2)).resolves.toEqual({
      url: "https://payments.example.test/checkout/29",
      orderId: 29,
      reused: true,
    });
    expect(repo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: 7, packId: 2 }),
      }),
    );
    expect(post).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });
  it("refuses a parallel click while the buyer's invoice is being created", async () => {
    lockFree = false;
    const post = jest.spyOn(axios, "post");
    await expect(service.createPayment(7, 2)).rejects.toThrow(
      "Another payment is being prepared",
    );
    expect(post).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });
  it("caps how many unpaid invoices one buyer can hold", async () => {
    repo.count.mockResolvedValue(5);
    const post = jest.spyOn(axios, "post");
    await expect(service.createPayment(7, 3)).rejects.toMatchObject({
      status: 429,
    });
    expect(post).not.toHaveBeenCalled();
  });
  it("accepts recursively sorted provider JSON and credits under a database lock", async () => {
    const body = { ...payload, metadata: { z: null, a: { z: 2, a: 1 } } };
    const canonical =
      '{"invoice_id":5001,"metadata":{"a":{"a":1,"z":2},"z":null},"order_id":"21","payment_id":91,"payment_status":"finished","price_amount":9.99,"price_currency":"usd"}';
    const signed = createHmac("sha512", secret).update(canonical).digest("hex");
    await expect(
      service.handleWebhook({ "x-nowpayments-sig": signed }, body),
    ).resolves.toEqual({ status: "ok" });
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(manager.findOne).toHaveBeenCalledWith(
      Transaction,
      expect.objectContaining({ lock: { mode: "pessimistic_write" } }),
    );
    expect(manager.increment).toHaveBeenCalledTimes(1);
    expect(users.invalidateUserCache).toHaveBeenCalledWith(7);
  });
  it.each([undefined, "not-hex", "f".repeat(128), ["f".repeat(128)]])(
    "rejects an invalid signature before database lookup",
    async (supplied) => {
      await expect(
        service.handleWebhook({ "x-nowpayments-sig": supplied }, payload),
      ).rejects.toThrow();
      expect(repo.findOne).not.toHaveBeenCalled();
      expect(manager.increment).not.toHaveBeenCalled();
    },
  );
  it("rejects tampering and a signed invalid order before lookup", async () => {
    await expect(
      service.handleWebhook(
        { "x-nowpayments-sig": signature(payload) },
        { ...payload, price_amount: 0.01 },
      ),
    ).rejects.toThrow("Invalid signature");
    await expect(send({ ...payload, order_id: "21.5" })).rejects.toThrow(
      "Invalid payment notification",
    );
    expect(repo.findOne).not.toHaveBeenCalled();
  });
  it("preserves approval across duplicate and sequential delayed callbacks", async () => {
    await send();
    for (const payment_status of ["waiting", "failed", "finished"])
      await send({ ...payload, payment_status });
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(manager.increment).toHaveBeenCalledTimes(1);
    expect(notifications.notify).toHaveBeenCalledTimes(1);
  });
  it("cannot reopen a payment when a delayed update overlaps successful crediting", async () => {
    let release: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    repo.findOne.mockImplementationOnce(async () => {
      const snapshot = { ...stored, status };
      await blocked;
      return snapshot;
    });
    const delayed = send({ ...payload, payment_status: "waiting" });
    await send();
    release();
    await delayed;
    await send();
    expect(repo.update).toHaveBeenCalledWith(
      { id: 21, status: Not(TransactionStatus.APPROVED) },
      { status: TransactionStatus.WAITING },
    );
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(manager.increment).toHaveBeenCalledTimes(1);
  });

  it("credits ONLY on finished status and never on intermediate statuses", async () => {
    for (const payment_status of [
      "confirming",
      "confirmed",
      "sending",
      "partially_paid",
      "waiting",
    ]) {
      await send({ ...payload, payment_status });
    }
    expect(manager.increment).not.toHaveBeenCalled();
    expect(status).not.toBe(TransactionStatus.APPROVED);

    await send({ ...payload, payment_status: "finished" });
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(manager.increment).toHaveBeenCalledTimes(1);
  });

  it("rejects crediting non-PURCHASE transactions", async () => {
    repo.findOne.mockResolvedValueOnce({
      ...stored,
      status: TransactionStatus.PENDING,
      type: TransactionType.SPEND,
    });
    await expect(send()).rejects.toThrow("Payment notification does not match");
    expect(manager.increment).not.toHaveBeenCalled();
  });

  it("rejects webhook when price_amount, price_currency, or externalId mismatches", async () => {
    for (const body of [
      { ...payload, price_currency: "eur" },
      { ...payload, price_amount: 1.0 },
      { ...payload, payment_id: 9999, invoice_id: 9998 },
    ])
      await expect(send(body)).rejects.toThrow(
        "Payment notification does not match",
      );
    expect(manager.increment).not.toHaveBeenCalled();
  });

  it("rejects a notification without its price, currency or invoice", async () => {
    const without = (field: string) =>
      Object.fromEntries(
        Object.entries(payload).filter(([key]) => key !== field),
      );
    for (const body of [
      without("price_amount"),
      without("price_currency"),
      Object.fromEntries(
        Object.entries(payload).filter(
          ([key]) => key !== "payment_id" && key !== "invoice_id",
        ),
      ),
    ])
      await expect(send(body as typeof payload)).rejects.toThrow(
        "Payment notification does not match",
      );
    expect(manager.increment).not.toHaveBeenCalled();
  });

  it("forbids admin updateTransactionStatus from mutating a terminal APPROVED transaction", async () => {
    status = TransactionStatus.APPROVED;
    await expect(
      service.updateTransactionStatus(21, TransactionStatus.DECLINED, 1),
    ).rejects.toThrow("Cannot modify an already approved transaction.");
    await expect(
      service.updateTransactionStatus(21, TransactionStatus.APPROVED, 1),
    ).rejects.toThrow("Cannot modify an already approved transaction.");
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(manager.increment).not.toHaveBeenCalled();
  });
  it("tracks confirming and partially paid IPNs as their own stages", async () => {
    await send({ ...payload, payment_status: "confirming" });
    expect(status).toBe(TransactionStatus.CONFIRMING);
    await send({ ...payload, payment_status: "partially_paid" });
    expect(status).toBe(TransactionStatus.PARTIALLY_PAID);
    await send({ ...payload, payment_status: "waiting" });
    expect(status).toBe(TransactionStatus.WAITING);
    expect(manager.increment).not.toHaveBeenCalled();
  });
  it("returns only the buyer's own order, with the balance once credited", async () => {
    const order = {
      id: 21,
      status: TransactionStatus.APPROVED,
      packId: 2,
      amount: 9.99,
      creditsAmount: 2000,
      createdAt: new Date("2026-12-02T10:00:00Z"),
      invoiceUrl: "https://payments.example.test/checkout/91",
    };
    repo.findOne.mockResolvedValueOnce(order);
    repo.manager.findOne.mockResolvedValueOnce({ id: 7, credits: 2150 });
    await expect(service.getOrder(7, 21)).resolves.toEqual(
      expect.objectContaining({
        id: 21,
        status: TransactionStatus.APPROVED,
        credits: 2000,
        balance: 2150,
        invoiceUrl: null,
      }),
    );
    expect(repo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 21, userId: 7 }),
      }),
    );
    repo.findOne.mockResolvedValueOnce(null);
    await expect(service.getOrder(8, 21)).rejects.toThrow("Order not found");
  });
  it("offers the newest unpaid invoice back to the buyer", async () => {
    repo.findOne.mockResolvedValueOnce({
      id: 22,
      status: TransactionStatus.WAITING,
      packId: 3,
      amount: 24.99,
      creditsAmount: 5000,
      createdAt: new Date(),
      invoiceUrl: "https://payments.example.test/checkout/92",
    });
    await expect(service.getOpenOrder(7)).resolves.toEqual({
      order: expect.objectContaining({
        id: 22,
        invoiceUrl: "https://payments.example.test/checkout/92",
        balance: null,
      }),
    });
    repo.findOne.mockResolvedValueOnce(null);
    await expect(service.getOpenOrder(7)).resolves.toEqual({ order: null });
  });
  it("rejects a signed IPN whose price or invoice belongs to another order", async () => {
    await expect(send({ ...payload, price_amount: 0.01 })).rejects.toThrow(
      "Payment notification does not match",
    );
    await expect(send({ ...payload, invoice_id: 9999 })).rejects.toThrow(
      "Payment notification does not match",
    );
    await expect(send({ ...payload, price_currency: "eur" })).rejects.toThrow(
      "Payment notification does not match",
    );
    expect(manager.increment).not.toHaveBeenCalled();
    await send({ ...payload, invoice_id: 5001 });
    expect(manager.increment).toHaveBeenCalledTimes(1);
  });
  it("never credits a refunded payment", async () => {
    await send({ ...payload, payment_status: "refunded" });
    expect(status).toBe(TransactionStatus.DECLINED);
    expect(manager.increment).not.toHaveBeenCalled();
  });
  it("takes the credits of a refunded purchase back once", async () => {
    status = TransactionStatus.APPROVED;
    let taken: { description: string } | null = null;
    const order = manager.findOne.getMockImplementation();
    manager.findOne.mockImplementation(async (entity, options) =>
      options?.where?.description ? taken : order?.(entity, options),
    );
    manager.decrement.mockResolvedValue({ affected: 1 });
    manager.create.mockImplementation((_entity, value) => value);
    manager.save.mockImplementation(async (value) => (taken = value));
    await send({ ...payload, payment_status: "refunded" });
    await send({ ...payload, payment_status: "refunded" });
    expect(manager.decrement).toHaveBeenCalledTimes(1);
    expect(manager.decrement).toHaveBeenCalledWith(
      expect.anything(),
      { id: 7 },
      "credits",
      2000,
    );
    expect(taken).toMatchObject({
      creditsAmount: -2000,
      description: "Refund of order 21",
    });
    expect(users.invalidateUserCache).toHaveBeenCalledWith(7);
  });
  it("reports a day-old unpaid invoice as declined", async () => {
    repo.findOne.mockResolvedValueOnce({
      id: 23,
      status: TransactionStatus.PENDING,
      packId: 2,
      amount: 9.99,
      creditsAmount: 2000,
      createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      invoiceUrl: "https://payments.example.test/checkout/93",
    });
    await expect(service.getOrder(7, 23)).resolves.toEqual(
      expect.objectContaining({
        status: TransactionStatus.DECLINED,
        invoiceUrl: null,
      }),
    );
  });
  it("emails one receipt to the invoice address when credits are added", async () => {
    billing.details.mockResolvedValue({
      details: { invoiceEmail: "invoices@example.test", fullName: "Acme Ltd" },
    });
    await send();
    await send();
    expect(email.sendPurchaseReceipt).toHaveBeenCalledTimes(1);
    expect(email.sendPurchaseReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "invoices@example.test",
        name: "Acme Ltd",
        orderId: 21,
        pack: "AI Explorer",
        credits: 2000,
        amount: 9.99,
        method: "crypto",
        paidAt: invoice.paidAt,
        invoice: { number: "GX-2026-000001", pdf: expect.any(Buffer) },
      }),
    );
    expect(invoices.issueAfterPayment).toHaveBeenCalledTimes(1);
    expect(invoices.issueAfterPayment).toHaveBeenCalledWith(21);
    // The in-app notice stays; the receipt is the only email.
    expect(notifications.notify).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        link: "/profile?receipt=21#billing",
        email: false,
      }),
    );
  });
  it("still sends the receipt when no invoice could be issued", async () => {
    invoices.issueAfterPayment.mockResolvedValue(null);
    await send();
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(email.sendPurchaseReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ invoice: null }),
    );
  });
  it("keeps the credits when the receipt cannot be sent", async () => {
    billing.details.mockRejectedValue(new Error("locked"));
    email.sendPurchaseReceipt.mockRejectedValue(new Error("smtp down"));
    await expect(send()).resolves.toEqual({ status: "ok" });
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(manager.increment).toHaveBeenCalledTimes(1);
    expect(email.sendPurchaseReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ email: "buyer@example.test" }),
    );
  });
  it("journals every IPN: forged, credited, repeated, mismatched and unknown", async () => {
    await expect(
      service.handleWebhook(
        { "x-nowpayments-sig": "f".repeat(128) },
        { ...payload, attacker_blob: "x".repeat(5000) },
        { ip: "203.0.113.9" },
      ),
    ).rejects.toThrow("Invalid signature");
    await service.handleWebhook(
      { "x-nowpayments-sig": signature(payload) },
      payload,
      { ip: "198.51.100.7" },
    );
    await send();
    await expect(send({ ...payload, price_amount: 1 })).rejects.toThrow(
      "Payment notification does not match",
    );
    repo.findOne.mockResolvedValueOnce(null);
    await expect(
      send({ ...payload, order_id: "999" }),
    ).resolves.toBeUndefined();

    const [forged, credited, repeat, mismatch, unknown] = recorded();
    expect(forged).toEqual(
      expect.objectContaining({
        source: PaymentEventSource.IPN,
        outcome: PaymentEventOutcome.BAD_SIGNATURE,
        signatureValid: false,
        sourceIp: "203.0.113.9",
      }),
    );
    expect(JSON.stringify(forged)).not.toContain("attacker_blob");
    expect(credited).toEqual(
      expect.objectContaining({
        outcome: PaymentEventOutcome.APPLIED,
        signatureValid: true,
        orderId: 21,
        paymentId: "91",
        providerStatus: "finished",
        statusBefore: TransactionStatus.PENDING,
        statusAfter: TransactionStatus.APPROVED,
        creditsAdded: 2000,
        sourceIp: "198.51.100.7",
      }),
    );
    expect(repeat.outcome).toBe(PaymentEventOutcome.UNCHANGED);
    expect(mismatch).toEqual(
      expect.objectContaining({
        outcome: PaymentEventOutcome.MISMATCH,
        note: "Price differs from the order",
      }),
    );
    expect(unknown).toEqual(
      expect.objectContaining({
        outcome: PaymentEventOutcome.UNKNOWN_ORDER,
        orderId: 999,
      }),
    );
    expect(manager.increment).toHaveBeenCalledTimes(1);
    expect(repo.update).toHaveBeenCalledWith(21, { paymentId: "91" });
  });
  it("still credits when the audit trail cannot be written", async () => {
    events.save.mockRejectedValue(new Error("disk full"));
    await expect(send()).resolves.toEqual({ status: "ok" });
    expect(status).toBe(TransactionStatus.APPROVED);
    expect(manager.increment).toHaveBeenCalledTimes(1);
  });
  it("applies a reconciliation snapshot quietly unless it changes something", async () => {
    const snapshot = { ...payload, payment_status: "waiting" };
    status = TransactionStatus.WAITING;
    await expect(
      service.applyProviderUpdate(snapshot, {
        source: PaymentEventSource.RECONCILE,
        signatureValid: null,
        expectedOrderId: 21,
        quiet: true,
      }),
    ).resolves.toEqual({
      outcome: PaymentEventOutcome.UNCHANGED,
      statusAfter: TransactionStatus.WAITING,
    });
    expect(events.save).not.toHaveBeenCalled();
    await expect(
      service.applyProviderUpdate(
        { ...payload, payment_status: "finished" },
        {
          source: PaymentEventSource.RECONCILE,
          signatureValid: null,
          expectedOrderId: 22,
          quiet: true,
        },
      ),
    ).resolves.toEqual({
      outcome: PaymentEventOutcome.INVALID,
      statusAfter: null,
    });
    expect(manager.increment).not.toHaveBeenCalled();
  });
  it("alerts the team about gateway failures and suspicious webhooks, not routine ones", async () => {
    jest.spyOn(axios, "post").mockRejectedValueOnce(
      Object.assign(new Error("boom"), {
        response: { status: 401, data: { message: "Invalid api key" } },
      }),
    );
    await expect(service.createPayment(7, 2)).rejects.toThrow(
      "Payment gateway error",
    );
    expect(alerts.alert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "nowpayments-invoice",
        severity: "critical",
        details: expect.objectContaining({
          "http status": 401,
          reason: "Invalid api key",
        }),
      }),
    );
    alerts.alert.mockClear();

    await send({ ...payload, payment_status: "waiting" });
    await send();
    expect(alerts.alert).not.toHaveBeenCalled();

    await expect(
      service.handleWebhook({ "x-nowpayments-sig": "0".repeat(128) }, payload),
    ).rejects.toThrow("Invalid signature");
    await expect(send({ ...payload, price_amount: 1 })).rejects.toThrow(
      "Payment notification does not match",
    );
    expect(
      alerts.alert.mock.calls.map(([alert]) => [alert.key, alert.severity]),
    ).toEqual([
      ["ipn-bad-signature", "warning"],
      ["ipn-mismatch:21", "critical"],
    ]);
  });
});
