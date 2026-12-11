export type AccountType = 'ASSET' | 'LIABILITY' | 'REVENUE' | 'EXPENSE' | 'RESERVE';
export type OwnerType = 'ORG' | 'USER' | 'SYSTEM';
export type EntryDirection = 'DEBIT' | 'CREDIT';
export type LedgerTxType =
  | 'TOPUP'
  | 'HOLD'
  | 'CAPTURE'
  | 'RELEASE'
  | 'REFUND'
  | 'ADJUSTMENT'
  | 'INVOICE_SETTLEMENT';

export const SYSTEM_ACCOUNTS = {
  FUNDING_CLEARING: 'system:funding:clearing',
  RESERVE_HOLD: 'system:reserve:hold',
  REVENUE: 'system:revenue',
} as const;

export interface LedgerAccount {
  id: string;
  code: string;
  accountType: AccountType;
  ownerType: OwnerType;
  ownerId: string | null;
  currency: string;
  allowNegative: boolean;
  balanceMicros: bigint;
  version: bigint;
  createdAt: Date;
  updatedAt: Date;
}

export interface LedgerTransaction {
  id: string;
  idempotencyKey: string;
  txType: LedgerTxType;
  parentTxId: string | null;
  status: 'POSTED' | 'REVERSED';
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface LedgerEntry {
  id: string;
  transactionId: string;
  idempotencyKey: string;
  accountId: string;
  direction: EntryDirection;
  amountMicros: bigint;
  balanceAfterMicros: bigint;
  createdAt: Date;
}

export interface PostLine {
  accountCode: string;
  direction: EntryDirection;
  amountMicros: bigint;
  legKey: string;
}

export interface HoldRequest {
  accountCode: string;
  amountMicros: bigint;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface HoldResult {
  transaction: LedgerTransaction;
  entries: LedgerEntry[];
  heldAmountMicros: bigint;
  remainingBalanceMicros: bigint;
  idempotentReplay: boolean;
}

export interface CaptureRequest {
  holdTxId: string;
  accountCode: string;
  heldAmountMicros: bigint;
  actualAmountMicros: bigint;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface CaptureResult {
  transaction: LedgerTransaction;
  entries: LedgerEntry[];
  capturedAmountMicros: bigint;
  releasedAmountMicros: bigint;
  idempotentReplay: boolean;
}

export interface ReleaseRequest {
  holdTxId: string;
  accountCode: string;
  heldAmountMicros: bigint;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface ReconciliationDiscrepancy {
  accountCode: string;
  storedBalanceMicros: bigint;
  computedBalanceMicros: bigint;
  deltaMicros: bigint;
}

export interface ReconciliationReport {
  balanced: boolean;
  totalDebitsMicros: bigint;
  totalCreditsMicros: bigint;
  negativeBalanceAccounts: string[];
  discrepancies: ReconciliationDiscrepancy[];
  checkedEntries: number;
  checkedAccounts: number;
}

export class InsufficientFundsError extends Error {
  constructor(
    public readonly accountCode: string,
    public readonly availableMicros: bigint,
    public readonly requestedMicros: bigint,
  ) {
    super(
      `Insufficient funds on ${accountCode}: available=${availableMicros} micros, requested=${requestedMicros} micros`,
    );
    this.name = 'InsufficientFundsError';
  }
}

export class UnbalancedTransactionError extends Error {
  constructor(
    public readonly totalDebits: bigint,
    public readonly totalCredits: bigint,
  ) {
    super(`Double-entry invariant violated: debits(${totalDebits}) !== credits(${totalCredits})`);
    this.name = 'UnbalancedTransactionError';
  }
}

export class LedgerValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LedgerValidationError';
  }
}
