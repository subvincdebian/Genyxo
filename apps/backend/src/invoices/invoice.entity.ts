import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from "typeorm";
import { ColumnNumericTransformer } from "../transactions/transaction.entity";

/**
 * A tax invoice for one paid credit purchase. Rows are written once and never
 * updated or deleted: a correction is a new document, not an edit. The seller
 * and buyer are frozen at issue time, so later changes to the billing profile
 * or company details never rewrite an issued invoice. There is deliberately
 * no foreign key to users or transactions: invoices must outlive a deleted
 * account for the statutory retention period.
 */
@Entity("invoices")
@Index("UQ_invoices_series_sequence", ["series", "sequence"], { unique: true })
export class Invoice {
  @PrimaryGeneratedColumn()
  id!: number;

  /** Printed number, e.g. GX-2026-000042. */
  @Index("UQ_invoices_number", { unique: true })
  @Column({ type: "varchar", length: 32 })
  number!: string;

  /** Numbering series (prefix and year); numbers run without gaps per series. */
  @Column({ type: "varchar", length: 20 })
  series!: string;

  @Column({ type: "int" })
  sequence!: number;

  @Index("UQ_invoices_transaction", { unique: true })
  @Column({ type: "int" })
  transactionId!: number;

  @Index("IDX_invoices_user")
  @Column({ type: "int" })
  userId!: number;

  @Column({ type: "datetime" })
  issuedAt!: Date;

  /** When the order was placed. */
  @Column({ type: "datetime" })
  orderedAt!: Date;

  /** When the payment was confirmed; null for purchases paid before invoicing existed. */
  @Column({ type: "datetime", nullable: true })
  paidAt!: Date | null;

  @Column({ type: "char", length: 3, default: "USD" })
  currency!: string;

  @Column({ type: "varchar", length: 120 })
  description!: string;

  @Column({ type: "int" })
  credits!: number;

  @Column("decimal", {
    precision: 10,
    scale: 2,
    transformer: new ColumnNumericTransformer(),
  })
  subtotal!: number;

  @Column("decimal", {
    precision: 10,
    scale: 2,
    transformer: new ColumnNumericTransformer(),
  })
  tax!: number;

  @Column("decimal", {
    precision: 10,
    scale: 2,
    transformer: new ColumnNumericTransformer(),
  })
  total!: number;

  @Column({ type: "varchar", length: 40 })
  paymentMethod!: string;

  /** Seller details as printed (JSON). Company data, not personal data. */
  @Column({ type: "text" })
  seller!: string;

  /** Buyer details as printed, sealed with AES-256-GCM like the billing profile. */
  @Column({ type: "text" })
  buyer!: string;

  /** Tax wording printed under the totals (exemption or reverse-charge note). */
  @Column({ type: "varchar", length: 300, nullable: true })
  taxNote!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}

/** Last number used in each series; locked while the next one is allocated. */
@Entity("invoice_sequences")
export class InvoiceSequence {
  @PrimaryColumn({ type: "varchar", length: 20 })
  series!: string;

  @Column({ type: "int", default: 0 })
  lastNumber!: number;
}
