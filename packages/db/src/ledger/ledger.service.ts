import { randomUUID } from 'crypto';
import {
  AccountType,
  CaptureRequest,
  CaptureResult,
  HoldRequest,
  HoldResult,
  InsufficientFundsError,
  LedgerAccount,
  LedgerEntry,
  LedgerTransaction,
  LedgerTxType,
  LedgerValidationError,
  OwnerType,
  PostLine,
  ReconciliationDiscrepancy,
  ReconciliationReport,
  ReleaseRequest,
  SYSTEM_ACCOUNTS,
  UnbalancedTransactionError,
} from './types';

export interface PgClientLike {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike & { release(): void }>;
}

export interface LedgerStore {
  ensureAccount(params: {
    code: string;
    accountType: AccountType;
    ownerType: OwnerType;
    ownerId?: string | null;
    currency?: string;
    allowNegative?: boolean;
  }): Promise<LedgerAccount>;

  getAccount(code: string): Promise<LedgerAccount | null>;

  postTransaction(params: {
    idempotencyKey: string;
    txType: LedgerTxType;
    parentTxId?: string | null;
    metadata?: Record<string, unknown>;
    lines: PostLine[];
  }): Promise<{
    transaction: LedgerTransaction;
    entries: LedgerEntry[];
    idempotentReplay: boolean;
  }>;

  reconcile(): Promise<ReconciliationReport>;
}

/**
 * Signed balance convention:
 * - CREDIT increases account balance (+amountMicros)
 * - DEBIT decreases account balance (-amountMicros)
 * Therefore, for every account:
 *   balance_micros === SUM(CREDIT) - SUM(DEBIT)
 * And globally across all entries:
 *   SUM(DEBIT) === SUM(CREDIT)  =>  SUM(all account balances) === 0
 */
function signedDelta(direction: 'DEBIT' | 'CREDIT', amountMicros: bigint): bigint {
  return direction === 'CREDIT' ? amountMicros : -amountMicros;
}

function assertBalancedLines(lines: PostLine[]): void {
  if (lines.length < 2) {
    throw new LedgerValidationError('Double-entry transaction requires at least 2 lines');
  }
  let debits = 0n;
  let credits = 0n;
  for (const line of lines) {
    if (line.amountMicros <= 0n) {
      throw new LedgerValidationError(`Line amount must be > 0, got ${line.amountMicros}`);
    }
    if (line.direction === 'DEBIT') {
      debits += line.amountMicros;
    } else {
      credits += line.amountMicros;
    }
  }
  if (debits !== credits) {
    throw new UnbalancedTransactionError(debits, credits);
  }
}

/**
 * PostgreSQL-backed ACID Double-Entry Ledger Store.
 * Uses SELECT ... FOR UPDATE ordered by account code to prevent deadlocks
 * and enforces idempotency + non-negative constraints inside a single SQL transaction.
 */
export class PostgresLedgerStore implements LedgerStore {
  constructor(private readonly pool: PgPoolLike) {}

  async ensureAccount(params: {
    code: string;
    accountType: AccountType;
    ownerType: OwnerType;
    ownerId?: string | null;
    currency?: string;
    allowNegative?: boolean;
  }): Promise<LedgerAccount> {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query<Record<string, unknown>>(
        `INSERT INTO ledger_accounts (code, account_type, owner_type, owner_id, currency, allow_negative)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (code) DO UPDATE SET updated_at = ledger_accounts.updated_at
         RETURNING id, code, account_type, owner_type, owner_id, currency, allow_negative, balance_micros, version, created_at, updated_at`,
        [
          params.code,
          params.accountType,
          params.ownerType,
          params.ownerId ?? null,
          params.currency ?? 'USD',
          params.allowNegative ?? false,
        ],
      );
      return this.mapAccount(rows[0]);
    } finally {
      client.release();
    }
  }

  async getAccount(code: string): Promise<LedgerAccount | null> {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query<Record<string, unknown>>(
        `SELECT id, code, account_type, owner_type, owner_id, currency, allow_negative, balance_micros, version, created_at, updated_at
         FROM ledger_accounts WHERE code = $1`,
        [code],
      );
      return rows[0] ? this.mapAccount(rows[0]) : null;
    } finally {
      client.release();
    }
  }

  async postTransaction(params: {
    idempotencyKey: string;
    txType: LedgerTxType;
    parentTxId?: string | null;
    metadata?: Record<string, unknown>;
    lines: PostLine[];
  }): Promise<{
    transaction: LedgerTransaction;
    entries: LedgerEntry[];
    idempotentReplay: boolean;
  }> {
    assertBalancedLines(params.lines);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const existingTx = await client.query<Record<string, unknown>>(
        `SELECT id, idempotency_key, tx_type, parent_tx_id, status, metadata, created_at
         FROM ledger_transactions WHERE idempotency_key = $1`,
        [params.idempotencyKey],
      );

      if (existingTx.rows.length > 0) {
        const tx = this.mapTx(existingTx.rows[0]);
        const existingEntries = await client.query<Record<string, unknown>>(
          `SELECT id, transaction_id, idempotency_key, account_id, direction, amount_micros, balance_after_micros, created_at
           FROM ledger_entries WHERE transaction_id = $1 ORDER BY created_at ASC`,
          [tx.id],
        );
        await client.query('COMMIT');
        return {
          transaction: tx,
          entries: existingEntries.rows.map((r) => this.mapEntry(r)),
          idempotentReplay: true,
        };
      }

      // Lock all involved accounts in deterministic sorted order to prevent deadlocks
      const uniqueCodes = Array.from(new Set(params.lines.map((l) => l.accountCode))).sort();
      const lockedAccounts = new Map<string, LedgerAccount>();

      const { rows: accountRows } = await client.query<Record<string, unknown>>(
        `SELECT id, code, account_type, owner_type, owner_id, currency, allow_negative, balance_micros, version, created_at, updated_at
         FROM ledger_accounts
         WHERE code = ANY($1::text[])
         ORDER BY code ASC
         FOR UPDATE`,
        [uniqueCodes],
      );

      for (const row of accountRows) {
        const acc = this.mapAccount(row);
        lockedAccounts.set(acc.code, acc);
      }

      for (const code of uniqueCodes) {
        if (!lockedAccounts.has(code)) {
          throw new LedgerValidationError(`Ledger account not found: ${code}`);
        }
      }

      // Insert transaction header
      const txResult = await client.query<Record<string, unknown>>(
        `INSERT INTO ledger_transactions (idempotency_key, tx_type, parent_tx_id, metadata)
         VALUES ($1, $2, $3, $4::jsonb)
         RETURNING id, idempotency_key, tx_type, parent_tx_id, status, metadata, created_at`,
        [
          params.idempotencyKey,
          params.txType,
          params.parentTxId ?? null,
          JSON.stringify(params.metadata ?? {}),
        ],
      );
      const tx = this.mapTx(txResult.rows[0]);

      // Apply each line, verifying non-negative balance constraint
      const createdEntries: LedgerEntry[] = [];
      for (const line of params.lines) {
        const acc = lockedAccounts.get(line.accountCode)!;
        const nextBalance = acc.balanceMicros + signedDelta(line.direction, line.amountMicros);

        if (!acc.allowNegative && nextBalance < 0n) {
          throw new InsufficientFundsError(acc.code, acc.balanceMicros, line.amountMicros);
        }

        acc.balanceMicros = nextBalance;
        acc.version += 1n;

        await client.query(
          `UPDATE ledger_accounts
           SET balance_micros = $1, version = $2, updated_at = NOW()
           WHERE id = $3`,
          [nextBalance.toString(), acc.version.toString(), acc.id],
        );

        const entryIdemKey = `${params.idempotencyKey}:${line.legKey}`;
        const entryRes = await client.query<Record<string, unknown>>(
          `INSERT INTO ledger_entries (transaction_id, idempotency_key, account_id, direction, amount_micros, balance_after_micros)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, transaction_id, idempotency_key, account_id, direction, amount_micros, balance_after_micros, created_at`,
          [
            tx.id,
            entryIdemKey,
            acc.id,
            line.direction,
            line.amountMicros.toString(),
            nextBalance.toString(),
          ],
        );
        createdEntries.push(this.mapEntry(entryRes.rows[0]));
      }

      await client.query('COMMIT');
      return { transaction: tx, entries: createdEntries, idempotentReplay: false };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async reconcile(): Promise<ReconciliationReport> {
    const client = await this.pool.connect();
    try {
      const totalsRes = await client.query<{
        total_debits: string;
        total_credits: string;
        entry_count: string;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'DEBIT'  THEN amount_micros ELSE 0 END), 0)::text AS total_debits,
           COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_micros ELSE 0 END), 0)::text AS total_credits,
           COUNT(*)::text AS entry_count
         FROM ledger_entries`,
      );

      const accountsRes = await client.query<{
        code: string;
        allow_negative: boolean;
        stored_balance: string;
        computed_balance: string;
      }>(
        `SELECT
           a.code,
           a.allow_negative,
           a.balance_micros::text AS stored_balance,
           COALESCE(SUM(CASE WHEN e.direction = 'CREDIT' THEN e.amount_micros ELSE -e.amount_micros END), 0)::text AS computed_balance
         FROM ledger_accounts a
         LEFT JOIN ledger_entries e ON e.account_id = a.id
         GROUP BY a.id, a.code, a.allow_negative, a.balance_micros`,
      );

      const totalDebitsMicros = BigInt(totalsRes.rows[0]?.total_debits ?? '0');
      const totalCreditsMicros = BigInt(totalsRes.rows[0]?.total_credits ?? '0');
      const checkedEntries = Number(totalsRes.rows[0]?.entry_count ?? '0');

      const negativeBalanceAccounts: string[] = [];
      const discrepancies: ReconciliationDiscrepancy[] = [];

      for (const row of accountsRes.rows) {
        const stored = BigInt(row.stored_balance);
        const computed = BigInt(row.computed_balance);
        if (!row.allow_negative && stored < 0n) {
          negativeBalanceAccounts.push(row.code);
        }
        if (stored !== computed) {
          discrepancies.push({
            accountCode: row.code,
            storedBalanceMicros: stored,
            computedBalanceMicros: computed,
            deltaMicros: stored - computed,
          });
        }
      }

      return {
        balanced:
          totalDebitsMicros === totalCreditsMicros &&
          negativeBalanceAccounts.length === 0 &&
          discrepancies.length === 0,
        totalDebitsMicros,
        totalCreditsMicros,
        negativeBalanceAccounts,
        discrepancies,
        checkedEntries,
        checkedAccounts: accountsRes.rows.length,
      };
    } finally {
      client.release();
    }
  }

  private mapAccount(row: Record<string, unknown>): LedgerAccount {
    return {
      id: String(row.id),
      code: String(row.code),
      accountType: row.account_type as AccountType,
      ownerType: row.owner_type as OwnerType,
      ownerId: row.owner_id ? String(row.owner_id) : null,
      currency: String(row.currency),
      allowNegative: Boolean(row.allow_negative),
      balanceMicros: BigInt(String(row.balance_micros)),
      version: BigInt(String(row.version)),
      createdAt: new Date(String(row.created_at)),
      updatedAt: new Date(String(row.updated_at)),
    };
  }

  private mapTx(row: Record<string, unknown>): LedgerTransaction {
    return {
      id: String(row.id),
      idempotencyKey: String(row.idempotency_key),
      txType: row.tx_type as LedgerTxType,
      parentTxId: row.parent_tx_id ? String(row.parent_tx_id) : null,
      status: row.status as 'POSTED' | 'REVERSED',
      metadata: (row.metadata as Record<string, unknown>) ?? {},
      createdAt: new Date(String(row.created_at)),
    };
  }

  private mapEntry(row: Record<string, unknown>): LedgerEntry {
    return {
      id: String(row.id),
      transactionId: String(row.transaction_id),
      idempotencyKey: String(row.idempotency_key),
      accountId: String(row.account_id),
      direction: row.direction as 'DEBIT' | 'CREDIT',
      amountMicros: BigInt(String(row.amount_micros)),
      balanceAfterMicros: BigInt(String(row.balance_after_micros)),
      createdAt: new Date(String(row.created_at)),
    };
  }
}

/**
 * In-memory ACID-equivalent LedgerStore for deterministic unit & concurrency testing.
 * Uses an async FIFO lock queue per account in sorted code order (mirroring PostgreSQL FOR UPDATE).
 */
export class InMemoryLedgerStore implements LedgerStore {
  private readonly accounts = new Map<string, LedgerAccount>();
  private readonly transactionsByIdem = new Map<string, LedgerTransaction>();
  private readonly entries: LedgerEntry[] = [];
  private readonly entryIdemKeys = new Set<string>();
  private readonly locks = new Map<string, Promise<void>>();

  constructor() {
    this.seedSystemAccounts();
  }

  private seedSystemAccounts(): void {
    const now = new Date();
    const seeds: Array<{ code: string; type: AccountType; allowNegative: boolean }> = [
      { code: SYSTEM_ACCOUNTS.FUNDING_CLEARING, type: 'ASSET', allowNegative: true },
      { code: SYSTEM_ACCOUNTS.RESERVE_HOLD, type: 'RESERVE', allowNegative: false },
      { code: SYSTEM_ACCOUNTS.REVENUE, type: 'REVENUE', allowNegative: false },
    ];
    for (const seed of seeds) {
      this.accounts.set(seed.code, {
        id: randomUUID(),
        code: seed.code,
        accountType: seed.type,
        ownerType: 'SYSTEM',
        ownerId: null,
        currency: 'USD',
        allowNegative: seed.allowNegative,
        balanceMicros: 0n,
        version: 0n,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  private async withLocks<T>(codes: string[], fn: () => Promise<T>): Promise<T> {
    const sorted = Array.from(new Set(codes)).sort();
    const releases: Array<() => void> = [];

    for (const code of sorted) {
      const prev = this.locks.get(code) ?? Promise.resolve();
      let release!: () => void;
      const next = new Promise<void>((resolve) => {
        release = resolve;
      });
      this.locks.set(code, prev.then(() => next));
      await prev;
      releases.push(release);
    }

    try {
      return await fn();
    } finally {
      for (const release of releases.reverse()) {
        release();
      }
    }
  }

  async ensureAccount(params: {
    code: string;
    accountType: AccountType;
    ownerType: OwnerType;
    ownerId?: string | null;
    currency?: string;
    allowNegative?: boolean;
  }): Promise<LedgerAccount> {
    const existing = this.accounts.get(params.code);
    if (existing) return { ...existing };

    const now = new Date();
    const acc: LedgerAccount = {
      id: randomUUID(),
      code: params.code,
      accountType: params.accountType,
      ownerType: params.ownerType,
      ownerId: params.ownerId ?? null,
      currency: params.currency ?? 'USD',
      allowNegative: params.allowNegative ?? false,
      balanceMicros: 0n,
      version: 0n,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.set(params.code, acc);
    return { ...acc };
  }

  async getAccount(code: string): Promise<LedgerAccount | null> {
    const acc = this.accounts.get(code);
    return acc ? { ...acc } : null;
  }

  async postTransaction(params: {
    idempotencyKey: string;
    txType: LedgerTxType;
    parentTxId?: string | null;
    metadata?: Record<string, unknown>;
    lines: PostLine[];
  }): Promise<{
    transaction: LedgerTransaction;
    entries: LedgerEntry[];
    idempotentReplay: boolean;
  }> {
    assertBalancedLines(params.lines);

    const involvedCodes = params.lines.map((l) => l.accountCode);
    return this.withLocks(involvedCodes, async () => {
      // Simulate async DB I/O boundary to exercise true concurrency interleaving
      await Promise.resolve();

      const existingTx = this.transactionsByIdem.get(params.idempotencyKey);
      if (existingTx) {
        const txEntries = this.entries.filter((e) => e.transactionId === existingTx.id);
        return { transaction: existingTx, entries: txEntries, idempotentReplay: true };
      }

      // Stage balance mutations so a failure rolls back cleanly
      const stagedBalances = new Map<string, bigint>();
      for (const line of params.lines) {
        const acc = this.accounts.get(line.accountCode);
        if (!acc) {
          throw new LedgerValidationError(`Ledger account not found: ${line.accountCode}`);
        }
        const current = stagedBalances.get(acc.code) ?? acc.balanceMicros;
        const next = current + signedDelta(line.direction, line.amountMicros);
        if (!acc.allowNegative && next < 0n) {
          throw new InsufficientFundsError(acc.code, current, line.amountMicros);
        }
        stagedBalances.set(acc.code, next);
      }

      const now = new Date();
      const tx: LedgerTransaction = {
        id: randomUUID(),
        idempotencyKey: params.idempotencyKey,
        txType: params.txType,
        parentTxId: params.parentTxId ?? null,
        status: 'POSTED',
        metadata: params.metadata ?? {},
        createdAt: now,
      };

      const createdEntries: LedgerEntry[] = [];
      const runningBalances = new Map<string, bigint>();

      for (const line of params.lines) {
        const acc = this.accounts.get(line.accountCode)!;
        const prevBal = runningBalances.get(acc.code) ?? acc.balanceMicros;
        const nextBal = prevBal + signedDelta(line.direction, line.amountMicros);
        runningBalances.set(acc.code, nextBal);

        const entryIdemKey = `${params.idempotencyKey}:${line.legKey}`;
        if (this.entryIdemKeys.has(entryIdemKey)) {
          throw new LedgerValidationError(`Duplicate entry idempotency_key: ${entryIdemKey}`);
        }
        this.entryIdemKeys.add(entryIdemKey);

        const entry: LedgerEntry = {
          id: randomUUID(),
          transactionId: tx.id,
          idempotencyKey: entryIdemKey,
          accountId: acc.id,
          direction: line.direction,
          amountMicros: line.amountMicros,
          balanceAfterMicros: nextBal,
          createdAt: now,
        };
        createdEntries.push(entry);
      }

      // Commit atomically
      this.transactionsByIdem.set(params.idempotencyKey, tx);
      this.entries.push(...createdEntries);
      for (const [code, finalBal] of runningBalances.entries()) {
        const acc = this.accounts.get(code)!;
        acc.balanceMicros = finalBal;
        acc.version += 1n;
        acc.updatedAt = now;
      }

      return { transaction: tx, entries: createdEntries, idempotentReplay: false };
    });
  }

  async reconcile(): Promise<ReconciliationReport> {
    let totalDebitsMicros = 0n;
    let totalCreditsMicros = 0n;
    const computedByAccountId = new Map<string, bigint>();

    for (const entry of this.entries) {
      if (entry.direction === 'DEBIT') {
        totalDebitsMicros += entry.amountMicros;
      } else {
        totalCreditsMicros += entry.amountMicros;
      }
      const prev = computedByAccountId.get(entry.accountId) ?? 0n;
      computedByAccountId.set(entry.accountId, prev + signedDelta(entry.direction, entry.amountMicros));
    }

    const negativeBalanceAccounts: string[] = [];
    const discrepancies: ReconciliationDiscrepancy[] = [];

    for (const acc of this.accounts.values()) {
      const computed = computedByAccountId.get(acc.id) ?? 0n;
      if (!acc.allowNegative && acc.balanceMicros < 0n) {
        negativeBalanceAccounts.push(acc.code);
      }
      if (acc.balanceMicros !== computed) {
        discrepancies.push({
          accountCode: acc.code,
          storedBalanceMicros: acc.balanceMicros,
          computedBalanceMicros: computed,
          deltaMicros: acc.balanceMicros - computed,
        });
      }
    }

    return {
      balanced:
        totalDebitsMicros === totalCreditsMicros &&
        negativeBalanceAccounts.length === 0 &&
        discrepancies.length === 0,
      totalDebitsMicros,
      totalCreditsMicros,
      negativeBalanceAccounts,
      discrepancies,
      checkedEntries: this.entries.length,
      checkedAccounts: this.accounts.size,
    };
  }
}

/**
 * High-level Financial Double-Entry Ledger Service implementing:
 * - topUp
 * - HOLD (pre-authorize before LLM/Media call)
 * - CAPTURE + automatic RELEASE of unused remainder
 * - full RELEASE (on failed LLM/Media call)
 * - reconcile()
 */
export class DoubleEntryLedgerService {
  constructor(private readonly store: LedgerStore) {}

  ensureOrgAccount(orgId: string, currency = 'USD'): Promise<LedgerAccount> {
    return this.store.ensureAccount({
      code: `org:${orgId}:available`,
      accountType: 'LIABILITY',
      ownerType: 'ORG',
      ownerId: orgId,
      currency,
      allowNegative: false,
    });
  }

  ensureUserAccount(userId: string, currency = 'USD'): Promise<LedgerAccount> {
    return this.store.ensureAccount({
      code: `user:${userId}:available`,
      accountType: 'LIABILITY',
      ownerType: 'USER',
      ownerId: userId,
      currency,
      allowNegative: false,
    });
  }

  getAccount(code: string): Promise<LedgerAccount | null> {
    return this.store.getAccount(code);
  }

  async topUp(params: {
    accountCode: string;
    amountMicros: bigint;
    idempotencyKey: string;
    metadata?: Record<string, unknown>;
  }) {
    return this.store.postTransaction({
      idempotencyKey: params.idempotencyKey,
      txType: 'TOPUP',
      metadata: params.metadata,
      lines: [
        {
          accountCode: SYSTEM_ACCOUNTS.FUNDING_CLEARING,
          direction: 'DEBIT',
          amountMicros: params.amountMicros,
          legKey: 'debit:clearing',
        },
        {
          accountCode: params.accountCode,
          direction: 'CREDIT',
          amountMicros: params.amountMicros,
          legKey: 'credit:account',
        },
      ],
    });
  }

  async hold(req: HoldRequest): Promise<HoldResult> {
    const res = await this.store.postTransaction({
      idempotencyKey: req.idempotencyKey,
      txType: 'HOLD',
      metadata: req.metadata,
      lines: [
        {
          accountCode: req.accountCode,
          direction: 'DEBIT',
          amountMicros: req.amountMicros,
          legKey: 'debit:account',
        },
        {
          accountCode: SYSTEM_ACCOUNTS.RESERVE_HOLD,
          direction: 'CREDIT',
          amountMicros: req.amountMicros,
          legKey: 'credit:reserve',
        },
      ],
    });

    const acc = await this.store.getAccount(req.accountCode);
    return {
      transaction: res.transaction,
      entries: res.entries,
      heldAmountMicros: req.amountMicros,
      remainingBalanceMicros: acc?.balanceMicros ?? 0n,
      idempotentReplay: res.idempotentReplay,
    };
  }

  /**
   * Captures actual token cost from the reserve hold to system:revenue,
   * and atomically releases any unused remainder back to the user/org account.
   */
  async capture(req: CaptureRequest): Promise<CaptureResult> {
    if (req.actualAmountMicros < 0n) {
      throw new LedgerValidationError('actualAmountMicros cannot be negative');
    }
    if (req.actualAmountMicros > req.heldAmountMicros) {
      throw new LedgerValidationError(
        `actualAmountMicros (${req.actualAmountMicros}) exceeds heldAmountMicros (${req.heldAmountMicros})`,
      );
    }

    const releasedAmountMicros = req.heldAmountMicros - req.actualAmountMicros;
    const lines: PostLine[] = [];

    if (req.actualAmountMicros > 0n) {
      lines.push(
        {
          accountCode: SYSTEM_ACCOUNTS.RESERVE_HOLD,
          direction: 'DEBIT',
          amountMicros: req.actualAmountMicros,
          legKey: 'debit:reserve:capture',
        },
        {
          accountCode: SYSTEM_ACCOUNTS.REVENUE,
          direction: 'CREDIT',
          amountMicros: req.actualAmountMicros,
          legKey: 'credit:revenue',
        },
      );
    }

    if (releasedAmountMicros > 0n) {
      lines.push(
        {
          accountCode: SYSTEM_ACCOUNTS.RESERVE_HOLD,
          direction: 'DEBIT',
          amountMicros: releasedAmountMicros,
          legKey: 'debit:reserve:release',
        },
        {
          accountCode: req.accountCode,
          direction: 'CREDIT',
          amountMicros: releasedAmountMicros,
          legKey: 'credit:account:release',
        },
      );
    }

    const res = await this.store.postTransaction({
      idempotencyKey: req.idempotencyKey,
      txType: req.actualAmountMicros > 0n ? 'CAPTURE' : 'RELEASE',
      parentTxId: req.holdTxId,
      metadata: {
        ...req.metadata,
        heldAmountMicros: req.heldAmountMicros.toString(),
        capturedAmountMicros: req.actualAmountMicros.toString(),
        releasedAmountMicros: releasedAmountMicros.toString(),
      },
      lines,
    });

    return {
      transaction: res.transaction,
      entries: res.entries,
      capturedAmountMicros: req.actualAmountMicros,
      releasedAmountMicros,
      idempotentReplay: res.idempotentReplay,
    };
  }

  async release(req: ReleaseRequest): Promise<CaptureResult> {
    return this.capture({
      holdTxId: req.holdTxId,
      accountCode: req.accountCode,
      heldAmountMicros: req.heldAmountMicros,
      actualAmountMicros: 0n,
      idempotencyKey: req.idempotencyKey,
      metadata: req.metadata,
    });
  }

  reconcile(): Promise<ReconciliationReport> {
    return this.store.reconcile();
  }
}
