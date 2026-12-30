# Purchases, credits and invoices

[Backend domains](README.md)

1. On `POST /payment/buy`, check the package and the server-side price in [PaymentService](../../apps/backend/src/payment/payment.service.ts). Two clicks on one package must not create two active invoices. The expiry rules are in [order-expiry.ts](../../apps/backend/src/transactions/order-expiry.ts).
2. For `POST /payment/webhook`, check the signature, purchase type, amount, currency and invoice identifier. Only `finished` gives grounds for a NOWPayments credit. Under a lock, persist the single transition to the approved state and the balance change. A repeat or late status must not undo the result.
3. For a missed callback, trace the [reconciliation](../../apps/backend/src/payment/payment-reconciliation.service.ts). For `GET /billing/purchases/:id/invoice`, check the purchase owner separately. Payer details are bound to the owner. The purchase list is returned in pages: `before` and `limit` in the request, `nextBefore` in the response.

[Organization subscriptions](../../apps/backend/src/billing/org-billing.controller.ts) have their own Stripe webhook and seat accounting. Verify the conditions against the [Stripe tests](../../apps/backend/src/billing/stripe-billing.service.spec.ts).

[Retries and races](../../apps/backend/src/payment/payment.service.spec.ts) · [Payer details](../../apps/backend/src/billing/billing.spec.ts) · [Invoices](../../apps/backend/src/invoices/invoices.service.spec.ts) · [Provider checks](../payments-launch-checklist.md)
