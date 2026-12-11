import { Injectable, Logger, BadRequestException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Stripe from "stripe";

export interface LedgerTopUpPort {
  ensureOrgAccount(
    orgId: string,
  ): Promise<{ code: string; balanceMicros: bigint }>;
  topUp(params: {
    accountCode: string;
    amountMicros: bigint;
    idempotencyKey: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ idempotentReplay: boolean }>;
}

export interface WebhookIdempotencyStore {
  /**
   * Atomically claims an event ID. Returns true if claimed (first time),
   * false if already processed/claimed (idempotent replay).
   */
  tryClaim(eventId: string, eventType: string): Promise<boolean>;
  releaseClaim?(eventId: string): Promise<void>;
}

export class PostgresWebhookIdempotencyStore implements WebhookIdempotencyStore {
  constructor(
    private readonly queryFn: (
      sql: string,
      params?: unknown[],
    ) => Promise<{ rows: unknown[] }>,
  ) {}

  async tryClaim(eventId: string, eventType: string): Promise<boolean> {
    const res = await this.queryFn(
      `INSERT INTO stripe_webhook_events (event_id, event_type, status)
       VALUES ($1, $2, 'PROCESSED')
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [eventId, eventType],
    );
    return res.rows.length > 0;
  }

  async releaseClaim(eventId: string): Promise<void> {
    await this.queryFn(
      `DELETE FROM stripe_webhook_events WHERE event_id = $1`,
      [eventId],
    );
  }
}

export class InMemoryWebhookIdempotencyStore implements WebhookIdempotencyStore {
  private readonly claimed = new Set<string>();

  async tryClaim(eventId: string): Promise<boolean> {
    if (this.claimed.has(eventId)) return false;
    this.claimed.add(eventId);
    return true;
  }

  async releaseClaim(eventId: string): Promise<void> {
    this.claimed.delete(eventId);
  }
}

export interface WebhookProcessResult {
  eventId: string;
  type: string;
  processed: boolean;
  idempotentReplay: boolean;
}

@Injectable()
export class StripeBillingService {
  private readonly logger = new Logger(StripeBillingService.name);
  private readonly stripe: Stripe | null;
  private readonly webhookSecret: string;
  private idempotencyStore: WebhookIdempotencyStore =
    new InMemoryWebhookIdempotencyStore();

  constructor(private readonly configService: ConfigService) {
    const apiKey = this.configService.get<string>("STRIPE_SECRET_KEY", "");
    this.webhookSecret = this.configService.get<string>(
      "STRIPE_WEBHOOK_SECRET",
      "",
    );
    this.stripe = apiKey ? new Stripe(apiKey) : null;
  }

  setIdempotencyStore(store: WebhookIdempotencyStore): void {
    this.idempotencyStore = store;
  }

  /**
   * Creates or updates a seat-based organization subscription in Stripe.
   */
  async updateOrgSeats(params: {
    subscriptionId: string;
    seatItemId: string;
    seats: number;
  }): Promise<{ subscriptionId: string; seats: number; status: string }> {
    if (params.seats < 1) {
      throw new BadRequestException("Seat count must be at least 1");
    }
    if (!this.stripe) {
      return {
        subscriptionId: params.subscriptionId,
        seats: params.seats,
        status: "active",
      };
    }

    const updated = await this.stripe.subscriptions.update(
      params.subscriptionId,
      {
        items: [{ id: params.seatItemId, quantity: params.seats }],
        proration_behavior: "create_prorations",
      },
    );

    return {
      subscriptionId: updated.id,
      seats: params.seats,
      status: updated.status,
    };
  }

  /**
   * Reports metered token usage to Stripe Billing Meters with idempotency identifier.
   */
  async reportMeteredUsage(params: {
    stripeCustomerId: string;
    meterEventName: string;
    value: number;
    idempotencyKey: string;
    timestamp?: number;
  }): Promise<{ reported: boolean; identifier: string }> {
    if (!this.stripe) {
      return { reported: false, identifier: params.idempotencyKey };
    }

    await this.stripe.billing.meterEvents.create({
      event_name: params.meterEventName,
      identifier: params.idempotencyKey,
      timestamp: params.timestamp ?? Math.floor(Date.now() / 1000),
      payload: {
        stripe_customer_id: params.stripeCustomerId,
        value: String(Math.max(0, Math.round(params.value))),
      },
    });

    return { reported: true, identifier: params.idempotencyKey };
  }

  /**
   * Lists automatic Stripe invoices for an organization customer.
   */
  async listOrgInvoices(stripeCustomerId: string, limit = 12) {
    if (!this.stripe || !stripeCustomerId) {
      return [];
    }
    const invoices = await this.stripe.invoices.list({
      customer: stripeCustomerId,
      limit: Math.min(50, Math.max(1, limit)),
    });
    return invoices.data.map((inv) => ({
      id: inv.id,
      number: inv.number,
      status: inv.status,
      amountPaidCents: inv.amount_paid,
      amountDueCents: inv.amount_due,
      currency: inv.currency,
      hostedInvoiceUrl: inv.hosted_invoice_url,
      createdAt: new Date(inv.created * 1000).toISOString(),
    }));
  }

  /**
   * Verifies Stripe signature and processes webhook events idempotently
   * using a persistent cross-replica WebhookIdempotencyStore.
   */
  async handleWebhook(
    rawBody: Buffer | string,
    signature: string | undefined,
    ledger?: LedgerTopUpPort,
  ): Promise<WebhookProcessResult> {
    let event: Stripe.Event;

    if (this.stripe && this.webhookSecret) {
      if (!signature) {
        throw new BadRequestException("Missing stripe-signature header");
      }
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.webhookSecret,
      );
    } else {
      event = JSON.parse(
        typeof rawBody === "string" ? rawBody : rawBody.toString("utf8"),
      ) as Stripe.Event;
    }

    return this.processEvent(event, ledger);
  }

  async processEvent(
    event: Stripe.Event,
    ledger?: LedgerTopUpPort,
  ): Promise<WebhookProcessResult> {
    const claimed = await this.idempotencyStore.tryClaim(event.id, event.type);
    if (!claimed) {
      return {
        eventId: event.id,
        type: event.type,
        processed: false,
        idempotentReplay: true,
      };
    }

    try {
      switch (event.type) {
        case "invoice.paid": {
          const invoice = event.data.object;
          const orgId =
            invoice.metadata?.orgId ??
            (typeof invoice.customer === "string"
              ? invoice.customer
              : undefined);
          const amountPaidCents = invoice.amount_paid ?? 0;

          if (orgId && amountPaidCents > 0 && ledger) {
            const account = await ledger.ensureOrgAccount(orgId);
            // 1 cent = 10_000 micro-USD
            const amountMicros = BigInt(amountPaidCents) * 10_000n;
            await ledger.topUp({
              accountCode: account.code,
              amountMicros,
              idempotencyKey: `stripe:invoice.paid:${invoice.id}`,
              metadata: {
                stripeEventId: event.id,
                stripeInvoiceId: invoice.id,
                currency: invoice.currency,
              },
            });
          }
          break;
        }

        case "invoice.payment_failed": {
          const invoice = event.data.object;
          this.logger.warn(`Stripe invoice payment failed: ${invoice.id}`);
          break;
        }

        case "customer.subscription.updated":
        case "customer.subscription.deleted": {
          const sub = event.data.object;
          this.logger.log(
            `Stripe subscription ${sub.id} transitioned to ${sub.status}`,
          );
          break;
        }

        default:
          break;
      }

      return {
        eventId: event.id,
        type: event.type,
        processed: true,
        idempotentReplay: false,
      };
    } catch (err) {
      // Release claim on transient failure so Stripe retry can succeed
      await this.idempotencyStore.releaseClaim?.(event.id);
      throw err;
    }
  }
}
