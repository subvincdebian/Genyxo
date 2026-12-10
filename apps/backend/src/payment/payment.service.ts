import {
  Injectable,
  BadRequestException,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Not, Repository } from "typeorm";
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
import { User } from "../users/user.entity";
import { NotificationType } from "../notifications/notification.entity";
import { UsersService } from "../users/users.service";
import { NotificationsService } from "../notifications/notifications.service";
import { frontendUrl } from "../common/frontend-url";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";

export const PACKS: Record<
  number,
  { name: string; price: number; credits: number }
> = {
  1: { name: "Start AI", price: 3.99, credits: 750 },
  2: { name: "AI Explorer", price: 9.99, credits: 2000 },
  3: { name: "Pro Creator", price: 24.99, credits: 5000 },
  4: { name: "AI Master", price: 49.99, credits: 10000 },
  5: { name: "Power Credits", price: 99.99, credits: 20000 },
  6: { name: "Titan Credits", price: 219.99, credits: 45000 },
};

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
          success_url: frontendUrl("/#success").href,
          cancel_url: frontendUrl("/#cancel").href,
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
      if (externalId) {
        await this.transactionRepo.update(savedTx.id, { externalId });
      }

      return { url: response.data.invoice_url };
    } catch (error: any) {
      this.logger.error(
        "NowPayments Create Error:",
        error.response?.data || error.message,
      );
      throw new BadRequestException("Payment gateway error");
    }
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
      select: ["id", "status", "type", "amount", "externalId"],
    });

    if (!transaction) return;
    // A delayed or repeated IPN must never reopen an already credited payment.
    if (transaction.status === TransactionStatus.APPROVED)
      return { status: "ok" };

    if (transaction.type !== TransactionType.PURCHASE) {
      this.logger.warn(
        `Ignoring webhook for non-purchase transaction ${txId} (type=${transaction.type})`,
      );
      throw new BadRequestException("Invalid payment transaction");
    }

    const priceCurrency =
      typeof body.price_currency === "string"
        ? body.price_currency.toLowerCase()
        : "";
    if (priceCurrency !== "usd") {
      this.logger.warn(
        `Webhook currency mismatch for tx ${txId}: got ${String(body.price_currency)}`,
      );
      throw new BadRequestException("Payment currency mismatch");
    }

    const priceAmount = Number(body.price_amount);
    if (
      !Number.isFinite(priceAmount) ||
      Math.abs(priceAmount - Number(transaction.amount)) > 0.01
    ) {
      this.logger.warn(
        `Webhook amount mismatch for tx ${txId}: expected ${transaction.amount}, got ${String(body.price_amount)}`,
      );
      throw new BadRequestException("Payment amount mismatch");
    }

    if (transaction.externalId != null) {
      const incomingIds = [body.payment_id, body.invoice_id]
        .filter((v) => v !== undefined && v !== null)
        .map(String);
      if (
        incomingIds.length === 0 ||
        !incomingIds.includes(String(transaction.externalId))
      ) {
        this.logger.warn(
          `Webhook externalId mismatch for tx ${txId}: expected ${transaction.externalId}, got ${incomingIds.join(",")}`,
        );
        throw new BadRequestException("Payment external ID mismatch");
      }
    }

    if (status === "finished") {
      await this.finalizeTransaction(txId);
    } else if (
      status === "failed" ||
      status === "expired" ||
      status === "rejected"
    ) {
      await this.transactionRepo.update(
        { id: txId, status: Not(TransactionStatus.APPROVED) },
        {
          status: TransactionStatus.DECLINED,
        },
      );
    } else if (status === "partially_paid") {
      await this.transactionRepo.update(
        { id: txId, status: Not(TransactionStatus.APPROVED) },
        {
          status: TransactionStatus.PARTIALLY_PAID,
        },
      );
    } else if (
      status === "confirming" ||
      status === "confirmed" ||
      status === "sending"
    ) {
      await this.transactionRepo.update(
        { id: txId, status: Not(TransactionStatus.APPROVED) },
        {
          status: TransactionStatus.CONFIRMING,
        },
      );
    } else {
      await this.transactionRepo.update(
        { id: txId, status: Not(TransactionStatus.APPROVED) },
        {
          status: TransactionStatus.WAITING,
        },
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
            type: true,
            creditsAmount: true,
            packId: true,
            userId: true,
            user: {
              id: true,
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
          creditsAmount: transaction.creditsAmount,
          packId: transaction.packId,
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
        link: "/profile#billing",
        action: "View billing",
      }),
    ]);
  }
}
