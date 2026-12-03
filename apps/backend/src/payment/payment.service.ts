import {
  Injectable,
  BadRequestException,
  Logger,
  NotFoundException,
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

/** NOWPayments ids arrive as numbers or strings; anything else is no id. */
function idOf(value: unknown): string | null {
  return typeof value === "number" || typeof value === "string"
    ? String(value)
    : null;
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
import { EmailService } from "../email/email.service";
import { BillingService } from "../billing/billing.service";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";

export { PACKS } from "./packs";

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    @InjectRepository(Transaction)
    private transactionRepo: Repository<Transaction>,
    private usersService: UsersService,
    private notificationsService: NotificationsService,
    private configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
    private readonly billingService: BillingService,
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
  ) {
    const pack = PACKS[packId];
    if (!pack) throw new BadRequestException("Package not found");
    if (method === "card" && !this.methods().card)
      throw new BadRequestException("Card payments are not available yet");

    const transaction = this.transactionRepo.create({
      userId,
      amount: pack.price,
      creditsAmount: pack.credits,
      packId,
      status: TransactionStatus.PENDING,
      provider: "NOWPAYMENTS",
      description: `${pack.name} · ${method === "card" ? "card" : "crypto"} checkout`,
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

  async handleWebhook(
    headers: Record<string, string | string[] | undefined>,
    body: Record<string, unknown>,
  ) {
    const signature = headers["x-nowpayments-sig"];
    const ipnSecret =
      this.configService.get<string>("NOWPAYMENTS_IPN_SECRET") ||
      process.env.NOWPAYMENTS_IPN_SECRET;
    if (
      typeof signature !== "string" ||
      !/^[a-f\d]{128}$/i.test(signature) ||
      !ipnSecret
    ) {
      this.logger.error("Missing signature or IPN secret configuration");
      throw new BadRequestException("Invalid signature configuration");
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new BadRequestException("Invalid payment notification");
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
      throw new BadRequestException("Invalid signature");
    }

    const txId = Number(body.order_id);
    const status = body.payment_status;
    if (
      !Number.isSafeInteger(txId) ||
      txId <= 0 ||
      typeof status !== "string"
    ) {
      throw new BadRequestException("Invalid payment notification");
    }

    const transaction = await this.transactionRepo.findOne({
      where: { id: txId },
      select: ["id", "status", "amount", "externalId", "provider", "type"],
    });

    if (!transaction) return;
    // Defence in depth on top of the signature: the notification must be
    // about this very invoice and price, never another order's payment.
    if (
      transaction.provider !== "NOWPAYMENTS" ||
      transaction.type !== TransactionType.PURCHASE ||
      (body.price_amount !== undefined &&
        !sameMoney(body.price_amount, transaction.amount)) ||
      (typeof body.price_currency === "string" &&
        body.price_currency.toLowerCase() !== "usd") ||
      (transaction.externalId &&
        idOf(body.invoice_id) !== null &&
        idOf(body.invoice_id) !== transaction.externalId &&
        idOf(body.payment_id) !== transaction.externalId)
    ) {
      this.logger.error(`IPN for order ${txId} does not match its invoice`);
      throw new BadRequestException("Payment notification does not match");
    }
    // A delayed or repeated IPN must never reopen an already credited payment.
    if (transaction.status === TransactionStatus.APPROVED)
      return { status: "ok" };

    if (status === "finished" || status === "confirmed") {
      await this.finalizeTransaction(txId);
    } else if (
      status === "failed" ||
      status === "expired" ||
      status === "rejected" ||
      status === "refunded"
    ) {
      await this.transactionRepo.update(
        { id: txId, status: Not(TransactionStatus.APPROVED) },
        {
          status: TransactionStatus.DECLINED,
        },
      );
    } else {
      // confirming / sending: the coins are on the way; partially_paid: the
      // buyer still owes the rest; anything else is still waiting for coins.
      const next =
        status === "confirming" || status === "sending"
          ? TransactionStatus.CONFIRMING
          : status === "partially_paid"
            ? TransactionStatus.PARTIALLY_PAID
            : TransactionStatus.WAITING;
      await this.transactionRepo.update(
        { id: txId, status: Not(TransactionStatus.APPROVED) },
        { status: next },
      );
    }

    return { status: "ok" };
  }

  async updateTransactionStatus(
    txId: number,
    newStatus: TransactionStatus,
    adminId: number,
  ) {
    const transaction = await this.transactionRepo.findOne({
      where: { id: txId },
      select: ["id", "status", "userId"],
    });

    if (!transaction) throw new NotFoundException("Transaction not found.");

    const previousStatus = transaction.status;

    if (newStatus === TransactionStatus.APPROVED) {
      await this.finalizeTransaction(txId);
    } else {
      await this.transactionRepo.update(txId, { status: newStatus });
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

  private async finalizeTransaction(txId: number) {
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

        if (!transaction || transaction.status === TransactionStatus.APPROVED) {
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
      return;
    }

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
      }),
      this.sendReceipt(txId, finalizationData),
    ]);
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
        paidAt: new Date(),
      });
    } catch {
      this.logger.error(`Receipt for order ${txId} was not sent`);
    }
  }
}
