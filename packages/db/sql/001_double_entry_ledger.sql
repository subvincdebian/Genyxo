-- Phase 8: Financial Double-Entry Immutable Ledger (PostgreSQL)
-- Amounts are stored in BIGINT micro-units (1 USD = 1_000_000 micros) to eliminate floating-point drift.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Ledger Accounts
CREATE TABLE IF NOT EXISTS ledger_accounts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            TEXT NOT NULL UNIQUE,
    account_type    TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE', 'RESERVE')),
    owner_type      TEXT NOT NULL CHECK (owner_type IN ('ORG', 'USER', 'SYSTEM')),
    owner_id        TEXT NULL,
    currency        CHAR(3) NOT NULL DEFAULT 'USD',
    allow_negative  BOOLEAN NOT NULL DEFAULT FALSE,
    balance_micros  BIGINT NOT NULL DEFAULT 0,
    version         BIGINT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_ledger_account_non_negative CHECK (allow_negative OR balance_micros >= 0)
);

CREATE INDEX IF NOT EXISTS idx_ledger_accounts_owner ON ledger_accounts (owner_type, owner_id);

-- 2. Ledger Transactions (Header)
CREATE TABLE IF NOT EXISTS ledger_transactions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT NOT NULL UNIQUE,
    tx_type         TEXT NOT NULL CHECK (tx_type IN ('TOPUP', 'HOLD', 'CAPTURE', 'RELEASE', 'REFUND', 'ADJUSTMENT', 'INVOICE_SETTLEMENT')),
    parent_tx_id    UUID NULL REFERENCES ledger_transactions(id),
    status          TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_transactions_parent ON ledger_transactions (parent_tx_id) WHERE parent_tx_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_transactions_created ON ledger_transactions (created_at DESC);

-- 3. Append-Only Ledger Entries (Double-Entry Lines)
CREATE TABLE IF NOT EXISTS ledger_entries (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id       UUID NOT NULL REFERENCES ledger_transactions(id),
    idempotency_key      TEXT NOT NULL UNIQUE,
    account_id           UUID NOT NULL REFERENCES ledger_accounts(id),
    direction            TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
    amount_micros        BIGINT NOT NULL CHECK (amount_micros > 0),
    balance_after_micros BIGINT NOT NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_account_created ON ledger_entries (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries (transaction_id);

-- 4. Immutability Guard: ledger_entries is strictly append-only
CREATE OR REPLACE FUNCTION fn_ledger_entries_immutable()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'ledger_entries is append-only and immutable (operation: %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON ledger_entries;
CREATE TRIGGER trg_ledger_entries_immutable
BEFORE UPDATE OR DELETE ON ledger_entries
FOR EACH ROW EXECUTE FUNCTION fn_ledger_entries_immutable();

-- 5. Deferred Double-Entry Invariant Guard: SUM(DEBIT) == SUM(CREDIT) per transaction
CREATE OR REPLACE FUNCTION fn_ledger_verify_double_entry()
RETURNS TRIGGER AS $$
DECLARE
    v_debits  BIGINT;
    v_credits BIGINT;
BEGIN
    SELECT
        COALESCE(SUM(CASE WHEN direction = 'DEBIT'  THEN amount_micros ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_micros ELSE 0 END), 0)
    INTO v_debits, v_credits
    FROM ledger_entries
    WHERE transaction_id = NEW.transaction_id;

    IF v_debits <> v_credits THEN
        RAISE EXCEPTION 'Double-entry invariant violated for tx %: debits (%) <> credits (%)',
            NEW.transaction_id, v_debits, v_credits;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_verify_double_entry ON ledger_entries;
CREATE CONSTRAINT TRIGGER trg_ledger_verify_double_entry
AFTER INSERT ON ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION fn_ledger_verify_double_entry();

-- 6. Seed System Accounts
INSERT INTO ledger_accounts (code, account_type, owner_type, owner_id, currency, allow_negative)
VALUES
    ('system:funding:clearing', 'ASSET',   'SYSTEM', NULL, 'USD', TRUE),
    ('system:reserve:hold',     'RESERVE', 'SYSTEM', NULL, 'USD', FALSE),
    ('system:revenue',          'REVENUE', 'SYSTEM', NULL, 'USD', FALSE)
ON CONFLICT (code) DO NOTHING;

-- 7. Persistent Idempotency Store for Stripe Webhooks (multi-replica safe)
CREATE TABLE IF NOT EXISTS stripe_webhook_events (
    event_id      TEXT PRIMARY KEY,
    event_type    TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'PROCESSED' CHECK (status IN ('PROCESSING', 'PROCESSED', 'FAILED')),
    payload_hash  TEXT NULL,
    processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stripe_webhook_events_processed_at ON stripe_webhook_events (processed_at DESC);
