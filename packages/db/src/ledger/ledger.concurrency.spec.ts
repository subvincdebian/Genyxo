import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DoubleEntryLedgerService, InMemoryLedgerStore } from './ledger.service';
import { InsufficientFundsError, SYSTEM_ACCOUNTS } from './types';

describe('DoubleEntryLedgerService — Financial Accuracy & Concurrency', () => {
  it('200 parallel deductions with balance for 1 request: 0 negative balances & 0 discrepancies', async () => {
    const store = new InMemoryLedgerStore();
    const ledger = new DoubleEntryLedgerService(store);

    const orgId = 'org-load-test';
    const account = await ledger.ensureOrgAccount(orgId);

    // Fund exactly enough for 1 request ($1.00 = 1_000_000 micros)
    const requestCost = 1_000_000n;
    await ledger.topUp({
      accountCode: account.code,
      amountMicros: requestCost,
      idempotencyKey: 'topup:load-test:1',
    });

    // Fire 200 parallel HOLD requests simultaneously
    const concurrency = 200;
    const results = await Promise.allSettled(
      Array.from({ length: concurrency }, (_, i) =>
        ledger.hold({
          accountCode: account.code,
          amountMicros: requestCost,
          idempotencyKey: `hold:load-test:${i}`,
          metadata: { worker: i },
        }),
      ),
    );

    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');

    assert.equal(succeeded.length, 1, 'Exactly 1 of 200 parallel holds must succeed');
    assert.equal(failed.length, concurrency - 1, '199 parallel holds must be rejected');

    for (const f of failed) {
      assert.equal(f.status, 'rejected');
      assert.ok(
        f.reason instanceof InsufficientFundsError,
        `Expected InsufficientFundsError, got ${String(f.reason)}`,
      );
    }

    const updatedAccount = await ledger.getAccount(account.code);
    assert.equal(updatedAccount?.balanceMicros, 0n, 'Balance must be exactly 0 (never negative)');

    const report = await ledger.reconcile();
    assert.equal(report.balanced, true, 'Ledger must be globally balanced');
    assert.equal(report.totalDebitsMicros, report.totalCreditsMicros);
    assert.equal(report.negativeBalanceAccounts.length, 0);
    assert.equal(report.discrepancies.length, 0);
  });

  it('HOLD -> CAPTURE + automatic RELEASE of remainder preserves double-entry invariant', async () => {
    const store = new InMemoryLedgerStore();
    const ledger = new DoubleEntryLedgerService(store);

    const account = await ledger.ensureUserAccount('user-42');
    await ledger.topUp({
      accountCode: account.code,
      amountMicros: 5_000_000n, // $5.00
      idempotencyKey: 'topup:user-42:1',
    });

    // Pre-authorize $1.00 before LLM call
    const hold = await ledger.hold({
      accountCode: account.code,
      amountMicros: 1_000_000n,
      idempotencyKey: 'hold:llm:req-1',
    });
    assert.equal(hold.remainingBalanceMicros, 4_000_000n);

    // Actual LLM token cost was $0.35 -> capture $0.35, auto-release $0.65
    const capture = await ledger.capture({
      holdTxId: hold.transaction.id,
      accountCode: account.code,
      heldAmountMicros: 1_000_000n,
      actualAmountMicros: 350_000n,
      idempotencyKey: 'capture:llm:req-1',
    });
    assert.equal(capture.capturedAmountMicros, 350_000n);
    assert.equal(capture.releasedAmountMicros, 650_000n);

    const userAcc = await ledger.getAccount(account.code);
    const revenueAcc = await ledger.getAccount(SYSTEM_ACCOUNTS.REVENUE);
    const reserveAcc = await ledger.getAccount(SYSTEM_ACCOUNTS.RESERVE_HOLD);

    assert.equal(userAcc?.balanceMicros, 4_650_000n, 'User should have $4.65 after $0.35 capture');
    assert.equal(revenueAcc?.balanceMicros, 350_000n, 'System revenue should be $0.35');
    assert.equal(reserveAcc?.balanceMicros, 0n, 'Reserve hold should be back to 0');

    // Idempotent replay of the same capture must NOT double-charge
    const replay = await ledger.capture({
      holdTxId: hold.transaction.id,
      accountCode: account.code,
      heldAmountMicros: 1_000_000n,
      actualAmountMicros: 350_000n,
      idempotencyKey: 'capture:llm:req-1',
    });
    assert.equal(replay.idempotentReplay, true);

    const report = await ledger.reconcile();
    assert.equal(report.balanced, true);
    assert.equal(report.discrepancies.length, 0);
  });
});
