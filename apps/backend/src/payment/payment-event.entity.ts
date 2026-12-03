import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";

/** Where a payment update came from. */
export enum PaymentEventSource {
  /** NOWPayments called our webhook (IPN). */
  IPN = "IPN",
  /** We asked the NOWPayments API during reconciliation. */
  RECONCILE = "RECONCILE",
}

/** What the update did to the order. */
export enum PaymentEventOutcome {
  /** The order changed status (and maybe got its credits). */
  APPLIED = "APPLIED",
  /** Valid, but nothing changed: a repeat or an older status. */
  UNCHANGED = "UNCHANGED",
  /** The signature was missing or wrong; nothing was read from it. */
  BAD_SIGNATURE = "BAD_SIGNATURE",
  /** Signed, but its price, currency or invoice belong to another order. */
  MISMATCH = "MISMATCH",
  /** Signed, but no order with that id exists. */
  UNKNOWN_ORDER = "UNKNOWN_ORDER",
  /** Malformed body or missing fields. */
  INVALID = "INVALID",
  /** Our side failed while applying it. */
  ERROR = "ERROR",
}

/**
 * Append-only audit trail of every payment notification and every
 * reconciliation answer, kept to settle disputes and investigate incidents.
 */
@Entity("payment_events")
@Index("IDX_payment_events_order_created", ["orderId", "createdAt"])
export class PaymentEvent {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 20, default: "NOWPAYMENTS" })
  provider!: string;

  @Column({ type: "enum", enum: PaymentEventSource })
  source!: PaymentEventSource;

  @Column({ type: "enum", enum: PaymentEventOutcome })
  outcome!: PaymentEventOutcome;

  /** Our transaction id (NOWPayments order_id), when one was given. */
  @Column({ type: "int", nullable: true })
  orderId!: number | null;

  @Index("IDX_payment_events_payment")
  @Column({ type: "varchar", length: 64, nullable: true })
  paymentId!: string | null;

  @Column({ type: "varchar", length: 64, nullable: true })
  invoiceId!: string | null;

  /** The status NOWPayments reported, e.g. "confirming" or "finished". */
  @Column({ type: "varchar", length: 32, nullable: true })
  providerStatus!: string | null;

  /** null for reconciliation, which uses our API key instead of a signature. */
  @Column({ type: "boolean", nullable: true })
  signatureValid!: boolean | null;

  @Column({ type: "varchar", length: 20, nullable: true })
  statusBefore!: string | null;

  @Column({ type: "varchar", length: 20, nullable: true })
  statusAfter!: string | null;

  @Column({ type: "int", default: 0 })
  creditsAdded!: number;

  /** Short human-readable reason, never a secret. */
  @Column({ type: "varchar", length: 255, nullable: true })
  note!: string | null;

  /** Caller address for IPNs, as reported by the proxy. */
  @Column({ type: "varchar", length: 64, nullable: true })
  sourceIp!: string | null;

  /** The provider payload (size-capped). Contains no secrets of ours. */
  @Column({ type: "json", nullable: true })
  payload!: Record<string, unknown> | null;

  @Index("IDX_payment_events_created")
  @CreateDateColumn()
  createdAt!: Date;
}
