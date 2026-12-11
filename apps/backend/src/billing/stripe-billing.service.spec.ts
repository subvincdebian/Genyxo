import { ConfigService } from "@nestjs/config";
import type Stripe from "stripe";
import {
  StripeBillingService,
  LedgerTopUpPort,
} from "./stripe-billing.service";

describe("StripeBillingService", () => {
  it("processes invoice.paid idempotently and credits org ledger exactly once", async () => {
    const config = new ConfigService({});
    const service = new StripeBillingService(config);

    const topUpCalls: Array<{
      accountCode: string;
      amountMicros: bigint;
      idempotencyKey: string;
    }> = [];
    const ledgerMock: LedgerTopUpPort = {
      async ensureOrgAccount(orgId: string) {
        return { code: `org:${orgId}:available`, balanceMicros: 0n };
      },
      async topUp(params) {
        topUpCalls.push({
          accountCode: params.accountCode,
          amountMicros: params.amountMicros,
          idempotencyKey: params.idempotencyKey,
        });
        return { idempotentReplay: false };
      },
    };

    const event = {
      id: "evt_test_invoice_1",
      type: "invoice.paid",
      data: {
        object: {
          id: "in_test_1",
          amount_paid: 4900, // $49.00
          currency: "usd",
          metadata: { orgId: "org-acme" },
        },
      },
    } as unknown as Stripe.Event;

    const first = await service.processEvent(event, ledgerMock);
    const second = await service.processEvent(event, ledgerMock);

    expect(first.processed).toBe(true);
    expect(first.idempotentReplay).toBe(false);
    expect(second.processed).toBe(false);
    expect(second.idempotentReplay).toBe(true);

    expect(topUpCalls).toHaveLength(1);
    expect(topUpCalls[0]).toEqual({
      accountCode: "org:org-acme:available",
      amountMicros: 49_000_000n,
      idempotencyKey: "stripe:invoice.paid:in_test_1",
    });
  });
});
