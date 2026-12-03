import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, In, Repository } from "typeorm";
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";
import { NowPaymentsClient, type ProviderPayment } from "./nowpayments.client";
import {
  PaymentEventOutcome,
  PaymentEventSource,
} from "./payment-event.entity";
import { PaymentService } from "./payment.service";
import { AlertsService } from "../alerts/alerts.service";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** NOWPayments expires unpaid payments after 7 days; look one day past it. */
const LOOKBACK_MS = 8 * 24 * HOUR;
/** Give the IPN a head start before asking the API ourselves. */
const GRACE_MS = 2 * MINUTE;
/** Orders checked in one run; keeps us far below NOWPayments rate limits. */
const BATCH = 25;
/** How long payment_events are kept. */
const EVENT_RETENTION_MS = 400 * 24 * HOUR;
const LOCK = "genyxo:payment-reconcile";

/** The further along NOWPayments is, the more a snapshot counts. */
const PRIORITY: Record<string, number> = {
  finished: 9,
  confirmed: 8,
  sending: 7,
  confirming: 6,
  partially_paid: 5,
  waiting: 4,
  refunded: 3,
  failed: 2,
  expired: 1,
};

export interface ReconcileSummary {
  ran: boolean;
  checked: number;
  applied: number;
  credited: number;
  noPaymentYet: number;
  skippedNoCredentials: number;
  errors: number;
}

/** How long to wait before asking about an order again. */
export function recheckAfter(
  order: { status: TransactionStatus; createdAt: Date },
  now = Date.now(),
) {
  if (order.status === TransactionStatus.DECLINED) return 6 * HOUR;
  const age = now - new Date(order.createdAt).getTime();
  if (age < HOUR) return 2 * MINUTE;
  if (age < 24 * HOUR) return 10 * MINUTE;
  return HOUR;
}

/** Of all payments made against one invoice, the one that went furthest. */
export function furthestPayment(
  payments: ProviderPayment[],
): ProviderPayment | null {
  let best: ProviderPayment | null = null;
  for (const payment of payments) {
    const rank = PRIORITY[String(payment.payment_status)] ?? 0;
    if (!best || rank > (PRIORITY[String(best.payment_status)] ?? 0))
      best = payment;
  }
  return best;
}

/**
 * Safety net for missed webhooks: asks NOWPayments about open orders and
 * applies the answer through the same rules as an IPN. Runs every few
 * minutes in a persistent backend, and from Vercel Cron in production
 * (GET /payment/reconcile). A MySQL named lock keeps runs from overlapping
 * across instances; crediting itself is idempotent either way.
 */
@Injectable()
export class PaymentReconciliationService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PaymentReconciliationService.name);
  private timer: NodeJS.Timeout | null = null;
  private first: NodeJS.Timeout | null = null;
  private warnedCredentials = false;

  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    private readonly dataSource: DataSource,
    private readonly client: NowPaymentsClient,
    private readonly payments: PaymentService,
    private readonly config: ConfigService,
    private readonly alerts: AlertsService,
  ) {}

  onModuleInit() {
    const disabled =
      process.env.VERCEL ||
      process.env.NODE_ENV === "test" ||
      this.config.get<string>("NOWPAYMENTS_RECONCILE") === "off";
    if (disabled || !this.client.configured()) return;
    const minutes = Math.min(
      60,
      Math.max(
        1,
        Number(this.config.get("NOWPAYMENTS_RECONCILE_MINUTES")) || 5,
      ),
    );
    const tick = () => void this.run("timer").catch(() => undefined);
    this.first = setTimeout(tick, MINUTE);
    this.timer = setInterval(tick, minutes * MINUTE);
    this.first.unref();
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
  }

  async run(trigger: "timer" | "cron" | "manual"): Promise<ReconcileSummary> {
    const summary: ReconcileSummary = {
      ran: false,
      checked: 0,
      applied: 0,
      credited: 0,
      noPaymentYet: 0,
      skippedNoCredentials: 0,
      errors: 0,
    };
    if (!this.client.configured()) return summary;
    // GET_LOCK belongs to one connection, so hold a dedicated one.
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      const [row] = (await runner.query("SELECT GET_LOCK(?, 0) AS ok", [
        LOCK,
      ])) as { ok: number | string }[];
      if (Number(row?.ok) !== 1) return summary;
      summary.ran = true;
      try {
        await this.reconcile(summary);
        await this.pruneEvents(runner);
      } finally {
        await runner.query("SELECT RELEASE_LOCK(?)", [LOCK]);
      }
    } finally {
      await runner.release();
    }
    if (summary.errors)
      void this.alerts.alert({
        key: "reconcile-errors",
        severity: "warning",
        title: "Payment reconciliation could not reach NOWPayments",
        details: { failed: summary.errors, checked: summary.checked, trigger },
      });
    if (summary.applied || summary.errors)
      this.logger.log(
        `Reconciliation (${trigger}): ${JSON.stringify(summary)}`,
      );
    return summary;
  }

  private async reconcile(summary: ReconcileSummary) {
    const now = Date.now();
    const candidates = await this.transactions
      .createQueryBuilder("t")
      .select([
        "t.id",
        "t.status",
        "t.createdAt",
        "t.checkedAt",
        "t.externalId",
        "t.paymentId",
        "t.amount",
      ])
      .where("t.provider = :provider", { provider: "NOWPAYMENTS" })
      .andWhere("t.type = :type", { type: TransactionType.PURCHASE })
      .andWhere({
        status: In([
          TransactionStatus.PENDING,
          TransactionStatus.WAITING,
          TransactionStatus.CONFIRMING,
          TransactionStatus.PARTIALLY_PAID,
          TransactionStatus.DECLINED,
        ]),
      })
      .andWhere("t.createdAt > :from", { from: new Date(now - LOOKBACK_MS) })
      .andWhere("t.createdAt < :until", { until: new Date(now - GRACE_MS) })
      // MySQL sorts NULL first: never-checked orders go first.
      .orderBy("t.checkedAt", "ASC")
      .limit(200)
      .getMany();
    const due = candidates
      .filter(
        (order) =>
          !order.checkedAt ||
          now - new Date(order.checkedAt).getTime() >= recheckAfter(order, now),
      )
      .slice(0, BATCH);

    for (const order of due) {
      summary.checked++;
      try {
        const snapshot = await this.lookup(order, summary);
        if (snapshot) {
          const credited = await this.apply(order, snapshot);
          if (credited.applied) summary.applied++;
          if (credited.credited) {
            summary.credited++;
            // A credit found here means the IPN never arrived: worth a look.
            this.logger.warn(
              `Order ${order.id} was credited by reconciliation; its IPN was missed`,
            );
            void this.alerts.alert({
              key: `ipn-missed:${order.id}`,
              severity: "warning",
              title:
                "Payment credited by reconciliation: its webhook never arrived",
              details: {
                order: order.id,
                hint: "Check NOWPAYMENTS_IPN_URL and that the webhook is reachable",
              },
            });
          }
        }
      } catch (error) {
        summary.errors++;
        this.logger.error(
          `Reconciling order ${order.id} failed: ${error instanceof Error ? error.message : "unknown"}`,
        );
        await this.payments.recordEvent({
          source: PaymentEventSource.RECONCILE,
          outcome: PaymentEventOutcome.ERROR,
          orderId: order.id,
          paymentId: order.paymentId ?? null,
          invoiceId: order.externalId ?? null,
          statusBefore: order.status,
          note: "NOWPayments API request failed",
        });
      } finally {
        await this.transactions.update(order.id, { checkedAt: new Date() });
      }
    }
  }

  /** What NOWPayments knows about this order right now, if anything. */
  private async lookup(order: Transaction, summary: ReconcileSummary) {
    if (order.paymentId) return this.client.getPayment(order.paymentId);
    if (!order.externalId) return null;
    if (!this.client.canListPayments()) {
      summary.skippedNoCredentials++;
      if (!this.warnedCredentials) {
        this.warnedCredentials = true;
        this.logger.warn(
          "Orders without any IPN cannot be reconciled: set NOWPAYMENTS_EMAIL and NOWPAYMENTS_PASSWORD",
        );
        void this.alerts.alert({
          key: "reconcile-no-credentials",
          severity: "warning",
          title: "Orders without any webhook cannot be reconciled",
          details: { fix: "Set NOWPAYMENTS_EMAIL and NOWPAYMENTS_PASSWORD" },
          windowMinutes: 24 * 60,
        });
      }
      return null;
    }
    const payments = await this.client.listInvoicePayments(order.externalId);
    const best = furthestPayment(
      payments.filter(
        (payment) => String(payment.invoice_id) === order.externalId,
      ),
    );
    if (!best) summary.noPaymentYet++;
    return best;
  }

  private async apply(order: Transaction, snapshot: ProviderPayment) {
    // Payments made from our invoice carry our order id; fill it in only
    // when the snapshot is provably about this order.
    const verified =
      String(snapshot.invoice_id ?? "") === order.externalId ||
      (order.paymentId &&
        String(snapshot.payment_id ?? "") === order.paymentId);
    if (!verified) return { applied: false, credited: false };
    const data: ProviderPayment = {
      ...snapshot,
      order_id: snapshot.order_id ?? String(order.id),
    };
    const before = order.status;
    const result = await this.payments.applyProviderUpdate(data, {
      source: PaymentEventSource.RECONCILE,
      signatureValid: null,
      expectedOrderId: order.id,
      quiet: true,
    });
    return {
      applied: result.outcome === PaymentEventOutcome.APPLIED,
      credited:
        result.outcome === PaymentEventOutcome.APPLIED &&
        result.statusAfter === TransactionStatus.APPROVED &&
        before !== TransactionStatus.APPROVED,
    };
  }

  private async pruneEvents(runner: {
    query: (sql: string, params?: unknown[]) => Promise<unknown>;
  }) {
    await runner.query(
      "DELETE FROM payment_events WHERE createdAt < ? LIMIT 1000",
      [new Date(Date.now() - EVENT_RETENTION_MS)],
    );
  }
}
