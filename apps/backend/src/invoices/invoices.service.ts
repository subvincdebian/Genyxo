import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectDataSource, InjectRepository } from "@nestjs/typeorm";
import {
  DataSource,
  IsNull,
  LessThan,
  MoreThan,
  Repository,
  type EntityManager,
} from "typeorm";
import { Invoice } from "./invoice.entity";
import { keepUntil } from "./invoice-retention";
import { renderInvoicePdf, type InvoiceParty } from "./invoice-pdf";
import { open, seal } from "../billing/field-crypto";
import { BillingService } from "../billing/billing.service";
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";
import { User } from "../users/user.entity";
import { PACKS } from "../payment/packs";
import { AlertsService } from "../alerts/alerts.service";

const PREFIX = /^[A-Z0-9]{1,8}$/;

/**
 * Tax invoices for paid credit purchases.
 *
 * Numbers run without gaps inside a series (prefix and calendar year, UTC):
 * the counter row is locked, advanced and the invoice inserted in one
 * database transaction, so a failure anywhere rolls the number back with it
 * and no number is ever skipped or used twice. AUTO_INCREMENT ids cannot give
 * that guarantee, which is why order ids are not invoice numbers.
 */
@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly billing: BillingService,
    @Optional() private readonly alerts?: AlertsService,
  ) {}

  /** Invoice of an order, if one was issued. */
  find(transactionId: number) {
    return this.invoices.findOne({ where: { transactionId } });
  }

  /**
   * Issues the invoice of a paid order, or returns the one already issued.
   * paidAt is the confirmation time when known (null for legacy orders).
   */
  async issue(transactionId: number, paidAt: Date | null): Promise<Invoice> {
    const existing = await this.find(transactionId);
    if (existing) return existing;
    const order = await this.transactions.findOne({
      where: { id: transactionId },
    });
    if (
      !order ||
      order.type !== TransactionType.PURCHASE ||
      order.status !== TransactionStatus.APPROVED ||
      !(Number(order.amount) > 0)
    )
      throw new ConflictException(
        "An invoice is issued only for a paid purchase",
      );
    const seller = this.seller();
    const { buyer, buyerCountry, buyerType } = await this.buyer(order.userId);
    const pack = order.packId ? PACKS[order.packId] : undefined;
    const credits = Math.round(Number(order.creditsAmount));
    const total = round(Number(order.amount));

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.dataSource.transaction(async (manager) => {
          const year = new Date().getUTCFullYear();
          const series = `${this.prefix()}-${year}`;
          await manager.query(
            "INSERT IGNORE INTO invoice_sequences (series, lastNumber) VALUES (?, 0)",
            [series],
          );
          const rows: { lastNumber: number }[] = await manager.query(
            "SELECT lastNumber FROM invoice_sequences WHERE series = ? FOR UPDATE",
            [series],
          );
          // The date is taken while the counter is held, so numbers and
          // issue dates rise together. A year that turned while waiting
          // retries in the new series.
          const issuedAt = new Date();
          if (issuedAt.getUTCFullYear() !== year) throw new YearTurned();
          const sequence = Number(rows[0]?.lastNumber ?? 0) + 1;
          await manager.query(
            "UPDATE invoice_sequences SET lastNumber = ? WHERE series = ?",
            [sequence, series],
          );
          const invoice = manager.create(Invoice, {
            number: `${series}-${String(sequence).padStart(6, "0")}`,
            series,
            sequence,
            transactionId: order.id,
            userId: order.userId,
            issuedAt,
            orderedAt: order.createdAt,
            paidAt,
            currency: "USD",
            description: `${pack?.name ?? "Credit pack"}: ${credits.toLocaleString("en-US")} credits`,
            credits,
            subtotal: total,
            tax: 0,
            total,
            paymentMethod: order.description?.endsWith("card checkout")
              ? "Card (via NOWPayments)"
              : "Cryptocurrency (NOWPayments)",
            seller: JSON.stringify(seller),
            buyer: seal(buyer, this.context(order.id)),
            taxNote: this.taxNote(),
            buyerCountry,
            buyerType,
            ipCountry: order.ipCountry ?? null,
          });
          return manager.save(invoice);
        });
      } catch (error) {
        if (error instanceof YearTurned) continue;
        // Issued meanwhile by another request: its number stands, ours rolled back.
        const issued = await this.find(transactionId);
        if (issued) return issued;
        throw error;
      }
    }
    throw new ConflictException("The invoice could not be numbered, try again");
  }

  /**
   * Issues the invoice right after a payment is credited. Never throws: a
   * failure alerts the team and the invoice is issued on first download.
   */
  async issueAfterPayment(transactionId: number) {
    try {
      return await this.issue(transactionId, new Date());
    } catch (error) {
      this.logger.error(
        `Invoice for order ${transactionId} was not issued: ${error instanceof Error ? error.message : "unknown"}`,
      );
      void this.alerts?.alert({
        key: "invoice-issue",
        severity: "critical",
        title: "An invoice could not be issued",
        details: {
          order: transactionId,
          reason: error instanceof Error ? error.message.slice(0, 200) : null,
        },
      });
      return null;
    }
  }

  async issueMissing(userId: number) {
    const paid = await this.transactions.find({
      where: {
        userId,
        type: TransactionType.PURCHASE,
        status: TransactionStatus.APPROVED,
        amount: MoreThan(0),
      },
      select: ["id"],
      order: { id: "ASC" },
    });
    for (const { id } of paid) await this.issue(id, null);
  }

  async forgetContacts(userId: number, manager: EntityManager) {
    const rows = await manager.find(Invoice, {
      where: { userId, buyerErasedAt: IsNull() },
      lock: { mode: "pessimistic_write" },
    });
    for (const row of rows) {
      const context = this.context(row.transactionId);
      const buyer = open<InvoiceParty>(row.buyer, context);
      if (!buyer.email) continue;
      await manager.update(
        Invoice,
        { id: row.id },
        {
          buyer: seal(
            {
              ...buyer,
              name:
                buyer.name === buyer.email ? `Customer ${userId}` : buyer.name,
              email: null,
            },
            context,
          ),
        },
      );
    }
  }

  async eraseExpired(now = new Date()) {
    if (this.config.get<string>("INVOICE_BUYER_ERASURE") !== "true") return 0;
    const old = await this.invoices.find({
      where: {
        buyerErasedAt: IsNull(),
        issuedAt: LessThan(new Date(Date.UTC(now.getUTCFullYear() - 6, 0, 1))),
      },
      order: { id: "ASC" },
    });
    let done = 0;
    for (const row of old) {
      if (keepUntil(row) > now) continue;
      const user = await this.users.findOne({
        where: { id: row.userId },
        select: ["id", "email"],
      });
      if (user && !user.email.endsWith("@deleted.invalid")) continue;
      const result = await this.invoices.update(
        { id: row.id, buyerErasedAt: IsNull() },
        {
          buyer: seal(
            { name: "Customer", lines: [], taxId: null, email: null },
            this.context(row.transactionId),
          ),
          buyerErasedAt: now,
        },
      );
      done += result.affected ?? 0;
    }
    return done;
  }

  /** PDF of the buyer's own invoice, issuing it first for older paid orders. */
  async pdfFor(userId: number, transactionId: number) {
    const order = await this.transactions.findOne({
      where: { id: transactionId, userId, type: TransactionType.PURCHASE },
    });
    if (!order) throw new NotFoundException("Purchase not found");
    if (order.status !== TransactionStatus.APPROVED)
      throw new ConflictException(
        "The invoice is available once the payment is confirmed",
      );
    const invoice =
      (await this.find(order.id)) ?? (await this.issue(order.id, null));
    return { invoice, pdf: await this.render(invoice) };
  }

  /** PDF of any invoice, for the team. */
  async pdfByTransaction(transactionId: number) {
    const invoice = await this.find(transactionId);
    if (!invoice) throw new NotFoundException("No invoice for this order");
    return { invoice, pdf: await this.render(invoice) };
  }

  render(invoice: Invoice) {
    return renderInvoicePdf({
      number: invoice.number,
      issuedAt: invoice.issuedAt,
      orderedAt: invoice.orderedAt,
      paidAt: invoice.paidAt,
      orderReference: `GX-${String(invoice.transactionId).padStart(6, "0")}`,
      currency: invoice.currency,
      description: invoice.description,
      subtotal: Number(invoice.subtotal),
      tax: Number(invoice.tax),
      total: Number(invoice.total),
      paymentMethod: invoice.paymentMethod,
      taxNote: invoice.taxNote,
      seller: JSON.parse(invoice.seller) as InvoiceParty,
      buyer: open<InvoiceParty>(
        invoice.buyer,
        this.context(invoice.transactionId),
      ),
    });
  }

  /**
   * Accounting check: every number from 1 to the series' counter must be an
   * issued invoice. Returns any missing or extra numbers (both should be empty).
   */
  async audit(series?: string) {
    const all: { series: string; lastNumber: number }[] =
      await this.dataSource.query(
        series
          ? "SELECT series, lastNumber FROM invoice_sequences WHERE series = ?"
          : "SELECT series, lastNumber FROM invoice_sequences ORDER BY series",
        series ? [series] : [],
      );
    const result: {
      series: string;
      issued: number;
      lastNumber: number;
      missing: number[];
    }[] = [];
    for (const row of all) {
      const issued: { sequence: number }[] = await this.dataSource.query(
        "SELECT sequence FROM invoices WHERE series = ? ORDER BY sequence",
        [row.series],
      );
      const seen = new Set(issued.map((item) => Number(item.sequence)));
      const missing: number[] = [];
      for (let n = 1; n <= Number(row.lastNumber) && missing.length < 100; n++)
        if (!seen.has(n)) missing.push(n);
      result.push({
        series: row.series,
        issued: issued.length,
        lastNumber: Number(row.lastNumber),
        missing,
      });
    }
    return {
      ok: result.every(
        (item) => !item.missing.length && item.issued === item.lastNumber,
      ),
      series: result,
    };
  }

  private context(transactionId: number) {
    return `invoice:${transactionId}`;
  }

  private prefix() {
    const value = (this.config.get<string>("INVOICE_PREFIX") || "GX")
      .trim()
      .toUpperCase();
    return PREFIX.test(value) ? value : "GX";
  }

  private taxNote() {
    const note = this.config.get<string>("INVOICE_TAX_NOTE")?.trim();
    return note ? note.slice(0, 300) : null;
  }

  /** The seller as configured for invoices (legal entity, not the brand). */
  seller(): InvoiceParty {
    const text = (key: string) => this.config.get<string>(key)?.trim() || "";
    return {
      name: text("INVOICE_SELLER_NAME") || "Genyxo",
      lines: text("INVOICE_SELLER_ADDRESS")
        .split(/\s*(?:\||\\n|\n)\s*/)
        .filter(Boolean)
        .slice(0, 6),
      taxId: text("INVOICE_SELLER_TAX_ID") || null,
      registration: text("INVOICE_SELLER_REGISTRATION") || null,
      email: text("INVOICE_SELLER_EMAIL") || "info@genyxo.com",
    };
  }

  /** Buyer from the billing profile, else the account name and email. */
  private async buyer(userId: number): Promise<{
    buyer: InvoiceParty;
    buyerCountry: string | null;
    buyerType: Invoice["buyerType"];
  }> {
    const details = await this.billing
      .details(userId)
      .then((result) => result.details)
      .catch(() => null);
    if (details) {
      const company = details.companyName?.trim();
      return {
        buyer: {
          name: company || details.fullName,
          contact: company ? details.fullName : null,
          lines: [
            details.line1,
            details.line2,
            [details.postalCode, details.city].filter(Boolean).join(" "),
            details.region,
            countryName(details.country),
          ].filter(Boolean),
          taxId: details.taxId || null,
          email: details.invoiceEmail,
        },
        buyerCountry: details.country,
        buyerType: company || details.taxId ? "company" : "person",
      };
    }
    const user = await this.users.findOne({
      where: { id: userId },
      select: ["id", "email", "name"],
    });
    return {
      buyer: {
        name: user?.name || user?.email || `Customer ${userId}`,
        lines: [],
        taxId: null,
        email: user?.email || null,
      },
      buyerCountry: null,
      buyerType: null,
    };
  }
}

class YearTurned extends Error {}

function round(value: number) {
  return Math.round(value * 100) / 100;
}

function countryName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
}
