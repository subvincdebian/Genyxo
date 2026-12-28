import { RedisCacheService } from "../common/redis-cache.service";
import {
  Injectable,
  BadRequestException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  ConflictException,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, MoreThan, Not, Repository } from "typeorm";
import axios from "axios";
import * as crypto from "crypto";
import * as https from "https";
import { ConfigService } from "@nestjs/config";

const paymentHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 50,
  maxFreeSockets: 20,
  timeout: 30000,
});

function sortNowPaymentsPayload(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortNowPaymentsPayload);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => [key, sortNowPaymentsPayload(entry)]),
  );
}
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";

/** Orders a buyer may still pay; NOWPayments invoices stay usable for hours. */
const OPEN_STATUSES = [
  TransactionStatus.PENDING,
  TransactionStatus.WAITING,
  TransactionStatus.PARTIALLY_PAID,
];
const OPEN_ORDER_WINDOW_MS = 3 * 60 * 60 * 1000;
/** How long an unpaid invoice is handed back instead of opening a new one. */
const REUSE_WINDOW_MS = 60 * 60 * 1000;
/** Unpaid invoices one buyer may hold at once (across packs). */
const MAX_OPEN_ORDERS = 5;

/** NOWPayments ids arrive as numbers or strings; anything else is no id. */
function idOf(value: unknown): string | null {
  return typeof value === "number" || typeof value === "string"
    ? String(value)
    : null;
}

/** NOWPayments payment status -> our order status (credits excluded). */
function providerStatusToOrder(status: string): TransactionStatus {
  switch (status) {
    // Credits only once the money has arrived ("finished"); "confirmed" is
    // still on its way to us.
    case "finished":
      return TransactionStatus.APPROVED;
    case "failed":
    case "expired":
    case "rejected":
    case "refunded":
      return TransactionStatus.DECLINED;
    // The coins are on the way.
    case "confirming":
    case "confirmed":
    case "sending":
      return TransactionStatus.CONFIRMING;
    // The buyer still owes the rest.
    case "partially_paid":
      return TransactionStatus.PARTIALLY_PAID;
    default:
      return TransactionStatus.WAITING;
  }
}

const PAYLOAD_LIMIT = 16_000;

/** A verified payload, kept whole unless it is unreasonably large. */
function trustedPayload(data: object): Record<string, unknown> | null {
  try {
    const text = JSON.stringify(data);
    return text.length <= PAYLOAD_LIMIT
      ? (JSON.parse(text) as Record<string, unknown>)
      : { truncated: true, size: text.length };
  } catch {
    return null;
  }
}

function sameMoney(a: unknown, b: unknown): boolean {
  const x = Number(a);
  const y = Number(b);
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Math.round(x * 100) === Math.round(y * 100)
  );
}

function safeInvoiceUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 512) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
import { User } from "../users/user.entity";
import { NotificationType } from "../notifications/notification.entity";
import { UsersService } from "../users/users.service";
import { NotificationsService } from "../notifications/notifications.service";
import { frontendUrl } from "../common/frontend-url";
import { STALE_ORDER_MS } from "../transactions/order-expiry";
import { PACKS } from "./packs";
import {
  PaymentEvent,
  PaymentEventOutcome,
  PaymentEventSource,
} from "./payment-event.entity";
import type { ProviderPayment } from "./nowpayments.client";
import { EmailService } from "../email/email.service";
import { AlertsService } from "../alerts/alerts.service";
import { BillingService } from "../billing/billing.service";
import { InvoicesService } from "../invoices/invoices.service";
import type { Invoice } from "../invoices/invoice.entity";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    @InjectRepository(Transaction)
    private transactionRepo: Repository<Transaction>,
    @InjectRepository(PaymentEvent)
    private eventRepo: Repository<PaymentEvent>,
    private usersService: UsersService,
    private notificationsService: NotificationsService,
    private configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
    private readonly billingService: BillingService,
    private readonly alerts: AlertsService,
    private readonly invoices: InvoicesService,
    private readonly cache: RedisCacheService,
  ) {}

  /**
   * Cards are paid on the NOWPayments checkout through its fiat on-ramp
   * partners (the buyer pays by card, the merchant receives crypto), so no
   * card merchant account is needed. The owner enables the on-ramp in the
   * NOWPayments dashboard and sets NOWPAYMENTS_CARD_ENABLED=true.
   */
  methods() {
    const card = /^(1|true|yes)$/i.test(
      this.configService.get<string>("NOWPAYMENTS_CARD_ENABLED") || "",
    );
    return { crypto: true, card, provider: "NOWPAYMENTS" };
  }

  async createPayment(
    userId: number,
    packId: number,
    method: "crypto" | "card" = "crypto",
    ipCountry: string | null = null,
  ) {
    const pack = PACKS[packId];
    if (!pack) throw new BadRequestException("Package not found");
    if (method === "card" && !this.methods().card)
      throw new BadRequestException("Card payments are not available yet");

    // One buyer's clicks are handled one at a time, so a double click can
    // never open two invoices.
    return this.withBuyerLock(userId, async () => {
      const reusable = await this.reusableOrder(userId, packId, method);
      if (reusable?.invoiceUrl)
        return {
          url: reusable.invoiceUrl,
          orderId: reusable.id,
          reused: true,
        };
      const open = await this.transactionRepo.count({
        where: {
          userId,
          type: TransactionType.PURCHASE,
          provider: "NOWPAYMENTS",
          status: In(OPEN_STATUSES),
          createdAt: MoreThan(new Date(Date.now() - REUSE_WINDOW_MS)),
        },
      });
      if (open >= MAX_OPEN_ORDERS)
        throw new HttpException(
          "Too many unpaid invoices. Finish or wait for one of them first.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      return this.openInvoice(userId, packId, method, ipCountry);
    });
  }

  /**
   * The buyer's unpaid invoice for the same pack and method from the last
   * hour. NOWPayments keeps the invoice page usable, so sending the buyer
   * back there beats opening a second one.
   */
  private async reusableOrder(
    userId: number,
    packId: number,
    method: "crypto" | "card",
  ) {
    const orders = await this.transactionRepo.find({
      where: {
        userId,
        packId,
        type: TransactionType.PURCHASE,
        provider: "NOWPAYMENTS",
        status: In(OPEN_STATUSES),
        createdAt: MoreThan(new Date(Date.now() - REUSE_WINDOW_MS)),
      },
      select: ["id", "invoiceUrl", "description", "status"],
      order: { createdAt: "DESC", id: "DESC" },
      take: 5,
    });
    return (
      orders.find(
        (order) =>
          order.invoiceUrl &&
          (order.description ?? "").endsWith(`${method} checkout`),
      ) ?? null
    );
  }

  private async withBuyerLock<T>(userId: number, work: () => Promise<T>) {
    const release = await this.cache.lock(`buy:${userId}`, 30_000, 10_000);
    if (!release)
      throw new ConflictException(
        "Another payment is being prepared. Try again in a moment.",
      );
    try {
      return await work();
    } finally {
      await release();
    }
  }

  private async openInvoice(
    userId: number,
    packId: number,
    method: "crypto" | "card",
    ipCountry: string | null,
  ) {
    const pack = PACKS[packId];
    const transaction = this.transactionRepo.create({
      userId,
      amount: pack.price,
      creditsAmount: pack.credits,
      packId,
      status: TransactionStatus.PENDING,
      provider: "NOWPAYMENTS",
      description: `${pack.name} · ${method === "card" ? "card" : "crypto"} checkout`,
      ipCountry,
    });

    const savedTx = await this.transactionRepo.save(transaction);

    try {
      const response = await axios.post(
        process.env.NOWPAYMENTS_API_URL!,
        {
          price_amount: pack.price,
          price_currency: "usd",
          order_id: savedTx.id.toString(),
          order_description: `Purchase: ${pack.name}`,
          ipn_callback_url: this.configService.get<string>(
            "NOWPAYMENTS_IPN_URL",
          ),
          // The checkout page plays the confirmation and sends the buyer to chat;
          // credits are still granted only by the signed IPN webhook.
          success_url: frontendUrl(
            `/checkout?status=success&pack=${packId}&order=${savedTx.id}`,
          ).href,
          cancel_url: frontendUrl(
            `/checkout?status=cancel&pack=${packId}&order=${savedTx.id}`,
          ).href,
        },
        {
          headers: {
            "x-api-key": this.configService.get<string>("NOWPAYMENTS_API_KEY"),
            "Content-Type": "application/json",
          },
          httpsAgent: paymentHttpsAgent,
          timeout: 15000,
        },
      );

      const externalId = response.data.payment_id || response.data.id;
      const invoiceUrl = safeInvoiceUrl(response.data.invoice_url);
      if (externalId || invoiceUrl) {
        await this.transactionRepo.update(savedTx.id, {
          ...(externalId ? { externalId: String(externalId) } : {}),
          ...(invoiceUrl ? { invoiceUrl } : {}),
        });
      }

      return { url: response.data.invoice_url, orderId: savedTx.id };
    } catch (error: any) {
      this.logger.error(
        "NowPayments Create Error:",
        error.response?.data || error.message,
      );
      void this.alerts.alert({
        key: "nowpayments-invoice",
        severity: "critical",
        title: "NOWPayments could not create an invoice",
        details: {
          order: savedTx.id,
          pack: pack.name,
          "http status": error.response?.status ?? "no response",
          reason:
            typeof error.response?.data?.message === "string"
              ? error.response.data.message
              : typeof error.code === "string"
                ? error.code
                : "unknown",
        },
      });
      // The order never got an invoice; close it so it is not shown as
      // waiting for payment or offered back to the buyer.
      await this.transactionRepo
        .update(savedTx.id, { status: TransactionStatus.DECLINED })
        .catch(() => undefined);
      throw new BadRequestException("Payment gateway error");
    }
  }

  /** One of the buyer's own orders, for the live status on /checkout. */
  async getOrder(userId: number, orderId: number) {
    const order = await this.transactionRepo.findOne({
      where: { id: orderId, userId, type: TransactionType.PURCHASE },
      select: [
        "id",
        "status",
        "packId",
        "amount",
        "creditsAmount",
        "createdAt",
        "invoiceUrl",
      ],
    });
    if (!order) throw new NotFoundException("Order not found");
    return this.describeOrder(userId, order);
  }

  /**
   * The newest unpaid NOWPayments order from the last few hours, so checkout
   * can send the buyer back to it instead of opening a second invoice.
   */
  async getOpenOrder(userId: number) {
    const order = await this.transactionRepo.findOne({
      where: {
        userId,
        type: TransactionType.PURCHASE,
        provider: "NOWPAYMENTS",
        status: In(OPEN_STATUSES),
        createdAt: MoreThan(new Date(Date.now() - OPEN_ORDER_WINDOW_MS)),
      },
      order: { createdAt: "DESC" },
      select: [
        "id",
        "status",
        "packId",
        "amount",
        "creditsAmount",
        "createdAt",
        "invoiceUrl",
      ],
    });
    if (!order || !order.invoiceUrl) return { order: null };
    return { order: await this.describeOrder(userId, order) };
  }

  private async describeOrder(userId: number, order: Transaction) {
    if (
      order.status === TransactionStatus.PENDING &&
      Date.now() - new Date(order.createdAt).getTime() > STALE_ORDER_MS
    ) {
      order.status = TransactionStatus.DECLINED;
    }
    const approved = order.status === TransactionStatus.APPROVED;
    const user = approved
      ? await this.transactionRepo.manager.findOne(User, {
          where: { id: userId },
          select: ["id", "credits"],
        })
      : null;
    return {
      id: order.id,
      status: order.status,
      packId: order.packId ?? null,
      amount: order.amount,
      credits: order.creditsAmount,
      createdAt: order.createdAt,
      // The invoice link only matters while the order can still be paid.
      invoiceUrl: OPEN_STATUSES.includes(order.status)
        ? (order.invoiceUrl ?? null)
        : null,
      balance: user ? Number(user.credits) : null,
    };
  }

  /**
   * NOWPayments IPN. Every call is written to payment_events, whatever its
   * outcome, before the HTTP answer goes back.
   */
  async handleWebhook(
    headers: Record<string, string | string[] | undefined>,
    body: Record<string, unknown>,
    meta: { ip?: string | null } = {},
  ) {
    const signature = headers["x-nowpayments-sig"];
    const ipnSecret =
      this.configService.get<string>("NOWPAYMENTS_IPN_SECRET") ||
      process.env.NOWPAYMENTS_IPN_SECRET;
    const event = {
      source: PaymentEventSource.IPN,
      sourceIp: meta.ip ?? null,
    };
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      await this.recordEvent({
        ...event,
        outcome: PaymentEventOutcome.INVALID,
        signatureValid: null,
        note: "Body is not a JSON object",
      });
      throw new BadRequestException("Invalid payment notification");
    }
    if (
      typeof signature !== "string" ||
      !/^[a-f\d]{128}$/i.test(signature) ||
      !ipnSecret
    ) {
      this.logger.error("Missing signature or IPN secret configuration");
      await this.recordEvent({
        ...event,
        outcome: PaymentEventOutcome.BAD_SIGNATURE,
        signatureValid: false,
        note: ipnSecret
          ? "Signature header missing or malformed"
          : "IPN secret not configured",
      });
      throw new BadRequestException("Invalid signature configuration");
    }

    // NOWPayments signs recursively sorted JSON, not form/query parameters.
    const jsonString = JSON.stringify(sortNowPaymentsPayload(body));
    const hmac = crypto.createHmac("sha512", ipnSecret);
    const calculatedSignature = hmac.update(jsonString).digest("hex");

    const sigBuf = Buffer.from(signature, "hex");
    const calcBuf = Buffer.from(calculatedSignature, "hex");

    if (
      sigBuf.length !== calcBuf.length ||
      !crypto.timingSafeEqual(sigBuf, calcBuf)
    ) {
      this.logger.error("Invalid signature");
      await this.recordEvent({
        ...event,
        outcome: PaymentEventOutcome.BAD_SIGNATURE,
        signatureValid: false,
        note: "Signature does not match",
      });
      throw new BadRequestException("Invalid signature");
    }

    const result = await this.applyProviderUpdate(body, {
      ...event,
      signatureValid: true,
    });
    if (
      result.outcome === PaymentEventOutcome.INVALID ||
      result.outcome === PaymentEventOutcome.MISMATCH
    ) {
      throw new BadRequestException(
        result.outcome === PaymentEventOutcome.MISMATCH
          ? "Payment notification does not match"
          : "Invalid payment notification",
      );
    }
    if (result.outcome === PaymentEventOutcome.ERROR)
      throw new ServiceUnavailableException("Payment update failed");
    // Unknown orders are acknowledged so NOWPayments stops retrying them.
    return result.outcome === PaymentEventOutcome.UNKNOWN_ORDER
      ? undefined
      : { status: "ok" };
  }

  /**
   * Applies a trusted NOWPayments payment snapshot (a signed IPN or our own
   * API call) to its order and records the result. Shared by the webhook
   * and reconciliation so both follow exactly the same rules.
   */
  async applyProviderUpdate(
    data: ProviderPayment,
    event: {
      source: PaymentEventSource;
      signatureValid: boolean | null;
      sourceIp?: string | null;
      expectedOrderId?: number;
      /** Reconciliation polls often; it records only what changed or failed. */
      quiet?: boolean;
    },
  ): Promise<{ outcome: PaymentEventOutcome; statusAfter: string | null }> {
    const txId = Number(data.order_id);
    const status = data.payment_status;
    const base = {
      source: event.source,
      signatureValid: event.signatureValid,
      sourceIp: event.sourceIp ?? null,
      orderId: Number.isSafeInteger(txId) && txId > 0 ? txId : null,
      paymentId: idOf(data.payment_id),
      invoiceId: idOf(data.invoice_id),
      providerStatus: typeof status === "string" ? status.slice(0, 32) : null,
      payload: trustedPayload(data),
    };
    if (
      !Number.isSafeInteger(txId) ||
      txId <= 0 ||
      typeof status !== "string" ||
      (event.expectedOrderId !== undefined && txId !== event.expectedOrderId)
    ) {
      await this.recordEvent({
        ...base,
        outcome: PaymentEventOutcome.INVALID,
        note: "order_id or payment_status missing or unexpected",
      });
      return { outcome: PaymentEventOutcome.INVALID, statusAfter: null };
    }

    const transaction = await this.transactionRepo.findOne({
      where: { id: txId },
      select: [
        "id",
        "status",
        "amount",
        "externalId",
        "paymentId",
        "provider",
        "type",
      ],
    });
    if (!transaction) {
      await this.recordEvent({
        ...base,
        outcome: PaymentEventOutcome.UNKNOWN_ORDER,
        note: "No such order",
      });
      return { outcome: PaymentEventOutcome.UNKNOWN_ORDER, statusAfter: null };
    }
    // Defence in depth on top of the signature: the notification must be
    // about this very invoice and price, never another order's payment. A
    // missing price, currency or invoice id counts as a mismatch too.
    const incomingIds = [idOf(data.invoice_id), idOf(data.payment_id)];
    const mismatch =
      transaction.provider !== "NOWPAYMENTS"
        ? "Order is not a NOWPayments purchase"
        : transaction.type !== TransactionType.PURCHASE
          ? "Order is not a purchase"
          : !sameMoney(data.price_amount, transaction.amount)
            ? "Price differs from the order"
            : typeof data.price_currency !== "string" ||
                data.price_currency.toLowerCase() !== "usd"
              ? "Currency is not USD"
              : transaction.externalId &&
                  !incomingIds.includes(transaction.externalId)
                ? "Invoice belongs to another order"
                : null;
    if (mismatch) {
      this.logger.error(`Payment update for order ${txId}: ${mismatch}`);
      await this.recordEvent({
        ...base,
        outcome: PaymentEventOutcome.MISMATCH,
        statusBefore: transaction.status,
        statusAfter: transaction.status,
        note: mismatch,
      });
      return {
        outcome: PaymentEventOutcome.MISMATCH,
        statusAfter: transaction.status,
      };
    }

    try {
      // Remember the payment id so reconciliation can ask about it directly.
      const paymentId = idOf(data.payment_id);
      if (paymentId && paymentId !== transaction.paymentId)
        await this.transactionRepo.update(txId, { paymentId });

      if (
        transaction.status === TransactionStatus.APPROVED &&
        status === "refunded"
      ) {
        const taken = await this.takeBack(txId);
        if (taken || !event.quiet)
          await this.recordEvent({
            ...base,
            outcome: taken
              ? PaymentEventOutcome.APPLIED
              : PaymentEventOutcome.UNCHANGED,
            statusBefore: transaction.status,
            statusAfter: transaction.status,
            creditsAdded: -taken,
            note: taken
              ? `Refunded, ${taken} credits taken back`
              : "Already refunded",
          });
        if (taken)
          void this.alerts.alert({
            key: `payment-refunded:${txId}`,
            severity: "critical",
            title: "A credited payment was refunded",
            details: { order: txId, credits: taken },
          });
        return {
          outcome: taken
            ? PaymentEventOutcome.APPLIED
            : PaymentEventOutcome.UNCHANGED,
          statusAfter: transaction.status,
        };
      }

      // A delayed or repeated update must never reopen a credited payment.
      if (transaction.status === TransactionStatus.APPROVED) {
        if (!event.quiet)
          await this.recordEvent({
            ...base,
            outcome: PaymentEventOutcome.UNCHANGED,
            statusBefore: transaction.status,
            statusAfter: transaction.status,
            note: "Already credited",
          });
        return {
          outcome: PaymentEventOutcome.UNCHANGED,
          statusAfter: transaction.status,
        };
      }

      let next: TransactionStatus;
      let credited = 0;
      if (status === "finished") {
        next = TransactionStatus.APPROVED;
        credited = await this.finalizeTransaction(txId);
      } else {
        next = providerStatusToOrder(status);
        if (next !== transaction.status)
          await this.transactionRepo.update(
            { id: txId, status: Not(TransactionStatus.APPROVED) },
            { status: next },
          );
      }
      const changed = next !== transaction.status;
      if (changed || !event.quiet)
        await this.recordEvent({
          ...base,
          outcome: changed
            ? PaymentEventOutcome.APPLIED
            : PaymentEventOutcome.UNCHANGED,
          statusBefore: transaction.status,
          statusAfter: next,
          creditsAdded: credited,
          note: credited ? `Credited ${credited}` : null,
        });
      return {
        outcome: changed
          ? PaymentEventOutcome.APPLIED
          : PaymentEventOutcome.UNCHANGED,
        statusAfter: next,
      };
    } catch (error) {
      this.logger.error(
        `Payment update for order ${txId} failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
      await this.recordEvent({
        ...base,
        outcome: PaymentEventOutcome.ERROR,
        statusBefore: transaction.status,
        note: "Applying the update failed",
      });
      return {
        outcome: PaymentEventOutcome.ERROR,
        statusAfter: transaction.status,
      };
    }
  }

  private takeBack(txId: number): Promise<number> {
    return this.transactionRepo.manager
      .transaction(async (manager) => {
        const order = await manager.findOne(Transaction, {
          where: { id: txId },
          select: {
            id: true,
            status: true,
            type: true,
            userId: true,
            creditsAmount: true,
          },
          lock: { mode: "pessimistic_write" },
        });
        if (
          order?.status !== TransactionStatus.APPROVED ||
          order.type !== TransactionType.PURCHASE
        )
          return 0;
        const description = `Refund of order ${txId}`;
        if (
          await manager.findOne(Transaction, {
            where: { userId: order.userId, description, provider: "INTERNAL" },
            select: { id: true },
          })
        )
          return 0;
        const credits = Number(order.creditsAmount);
        await manager.decrement(User, { id: order.userId }, "credits", credits);
        await manager.save(
          manager.create(Transaction, {
            userId: order.userId,
            amount: 0,
            creditsAmount: -credits,
            status: TransactionStatus.APPROVED,
            type: TransactionType.SPEND,
            provider: "INTERNAL",
            description,
          }),
        );
        return credits;
      })
      .then(async (credits) => {
        if (credits) {
          const order = await this.transactionRepo.findOne({
            where: { id: txId },
            select: ["id", "userId"],
          });
          if (order) await this.usersService.invalidateUserCache(order.userId);
        }
        return credits;
      });
  }

  /** The audit trail of one order, newest first (admin only). */
  async paymentEvents(orderId: number) {
    return this.eventRepo.find({
      where: { orderId },
      order: { createdAt: "DESC", id: "DESC" },
      take: 200,
    });
  }

  /** Writing the audit trail must never break payment handling itself. */
  async recordEvent(
    event: Partial<PaymentEvent> & {
      source: PaymentEventSource;
      outcome: PaymentEventOutcome;
    },
  ) {
    try {
      const { sourceIp, note, ...rest } = event;
      await this.eventRepo.save(
        this.eventRepo.create({
          provider: "NOWPAYMENTS",
          creditsAdded: 0,
          ...rest,
          sourceIp: sourceIp ? String(sourceIp).slice(0, 64) : null,
          note: note ? note.slice(0, 255) : null,
        }),
      );
    } catch (error) {
      this.logger.error(
        `Payment event could not be recorded: ${error instanceof Error ? error.message : "unknown"}`,
      );
    }
    this.alertFor(event);
  }

  /** Payment events the team must hear about, not only find in the logs. */
  private alertFor(
    event: Partial<PaymentEvent> & {
      outcome: PaymentEventOutcome;
      source: PaymentEventSource;
    },
  ) {
    const rules: Partial<
      Record<
        PaymentEventOutcome,
        { key: string; severity: "critical" | "warning"; title: string }
      >
    > = {
      [PaymentEventOutcome.BAD_SIGNATURE]: {
        key: "ipn-bad-signature",
        severity: "warning",
        title: "Rejected a payment webhook with a bad signature",
      },
      [PaymentEventOutcome.MISMATCH]: {
        key: `ipn-mismatch:${event.orderId ?? "none"}`,
        severity: "critical",
        title: "A signed payment update did not match its order",
      },
      [PaymentEventOutcome.UNKNOWN_ORDER]: {
        key: "ipn-unknown-order",
        severity: "warning",
        title: "A signed payment update named an unknown order",
      },
      [PaymentEventOutcome.ERROR]: {
        key: `payment-apply-error:${event.source}`,
        severity: "critical",
        title: "Applying a payment update failed",
      },
    };
    const rule = rules[event.outcome];
    if (!rule) return;
    void this.alerts.alert({
      ...rule,
      details: {
        source: event.source,
        order: event.orderId ?? null,
        "provider status": event.providerStatus ?? null,
        "order status": event.statusBefore ?? null,
        reason: event.note ?? null,
        "caller ip": event.sourceIp ?? null,
      },
    });
  }

  async updateTransactionStatus(
    txId: number,
    newStatus: TransactionStatus,
    adminId: number,
  ) {
    const transaction = await this.transactionRepo.findOne({
      where: { id: txId },
      select: ["id", "status", "userId", "type"],
    });

    if (!transaction) throw new NotFoundException("Transaction not found.");

    if (transaction.status === TransactionStatus.APPROVED) {
      throw new BadRequestException(
        "Cannot modify an already approved transaction.",
      );
    }

    const previousStatus = transaction.status;

    if (newStatus === TransactionStatus.APPROVED) {
      if (transaction.type !== TransactionType.PURCHASE) {
        throw new BadRequestException(
          "Only purchase transactions can be approved.",
        );
      }
      await this.finalizeTransaction(txId);
    } else {
      const updated = await this.transactionRepo.update(
        { id: txId, status: Not(TransactionStatus.APPROVED) },
        { status: newStatus },
      );
      if (updated.affected === 0) {
        throw new BadRequestException(
          "Cannot modify an already approved transaction.",
        );
      }
    }

    await this.auditService.record({
      action:
        newStatus === TransactionStatus.APPROVED
          ? AuditAction.TRANSACTION_APPROVED
          : AuditAction.TRANSACTION_DECLINED,
      actorId: adminId,
      userId: transaction.userId,
      resource: "transactions",
      resourceId: String(txId),
      oldValues: { status: previousStatus },
      newValues: { status: newStatus },
    });

    this.logger.log(
      `Transaction ${txId} status updated to ${newStatus} by admin ${adminId}`,
    );

    return { status: "success", newStatus };
  }

  /** Credits the order once; returns the credits added (0 if already done). */
  private async finalizeTransaction(txId: number): Promise<number> {
    const finalizationData = await this.transactionRepo.manager.transaction(
      async (manager) => {
        const transaction = await manager.findOne(Transaction, {
          where: { id: txId },
          relations: {
            user: true,
          },
          select: {
            id: true,
            status: true,
            type: true,
            creditsAmount: true,
            packId: true,
            userId: true,
            amount: true,
            description: true,
            user: {
              id: true,
              email: true,
              name: true,
            },
          },
          lock: { mode: "pessimistic_write" },
        });

        if (
          !transaction ||
          transaction.status === TransactionStatus.APPROVED ||
          transaction.type !== TransactionType.PURCHASE
        ) {
          return null;
        }

        const user = transaction.user;
        if (!user) throw new Error("User not found for transaction");

        await manager.update(Transaction, txId, {
          status: TransactionStatus.APPROVED,
        });

        await manager.increment(
          User,
          { id: user.id },
          "credits",
          transaction.creditsAmount,
        );

        return {
          userId: user.id,
          email: user.email,
          name: user.name ?? null,
          creditsAmount: transaction.creditsAmount,
          packId: transaction.packId,
          amount: transaction.amount,
          method: transaction.description?.endsWith("card checkout")
            ? ("card" as const)
            : ("crypto" as const),
        };
      },
    );

    if (!finalizationData) {
      return 0;
    }

    // The invoice is numbered before the receipt goes out, so the one email
    // the buyer gets carries it. Issuing never blocks or undoes the credits.
    const invoice = await this.invoices.issueAfterPayment(txId);
    await Promise.all([
      this.usersService.invalidateUserCache(finalizationData.userId),
      finalizationData.packId
        ? this.usersService.processReferralBonus(
            finalizationData.userId,
            finalizationData.packId,
          )
        : Promise.resolve(),
      this.notificationsService.notify(finalizationData.userId, {
        category: "billing",
        title: "Payment successful",
        message: `${finalizationData.creditsAmount} credits were added to your balance.`,
        type: NotificationType.SYSTEM,
        link: `/profile?receipt=${txId}#billing`,
        action: "View receipt",
        // The receipt below is the payment email; no second one.
        email: false,
      }),
      this.sendReceipt(txId, finalizationData, invoice),
    ]);
    return Number(finalizationData.creditsAmount);
  }

  /**
   * Emails the receipt to the invoice address from the billing profile, or
   * the account email. Runs once per order: finalizeTransaction only gets
   * here for the call that actually credited it. A mail failure never undoes
   * the credits.
   */
  private async sendReceipt(
    txId: number,
    data: {
      userId: number;
      email: string;
      name: string | null;
      creditsAmount: number;
      packId?: number | null;
      amount: number;
      method: "crypto" | "card";
    },
    invoice: Invoice | null,
  ) {
    try {
      let email = data.email;
      let name = data.name;
      try {
        const billing = await this.billingService.details(data.userId);
        if (billing.details?.invoiceEmail) email = billing.details.invoiceEmail;
        if (billing.details?.fullName) name = billing.details.fullName;
      } catch {
        // Unreadable billing details: fall back to the account email.
      }
      if (!email) return;
      await this.emailService.sendPurchaseReceipt({
        email,
        name,
        orderId: txId,
        pack: (data.packId && PACKS[data.packId]?.name) || "Credit pack",
        credits: Number(data.creditsAmount),
        amount: Number(data.amount),
        method: data.method,
        paidAt: invoice?.paidAt ?? new Date(),
        invoice: invoice
          ? {
              number: invoice.number,
              pdf: await this.invoices.render(invoice).catch(() => null),
            }
          : null,
      });
    } catch {
      this.logger.error(`Receipt for order ${txId} was not sent`);
    }
  }
}
