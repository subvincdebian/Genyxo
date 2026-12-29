# Покупки, кредиты и счета

[Домены backend](README.md)

1. При `POST /payment/buy` проверьте пакет и серверную стоимость в [PaymentService](../../apps/backend/src/payment/payment.service.ts). Два клика по одному пакету не должны создавать два активных счёта. Правила срока действия находятся в [order-expiry.ts](../../apps/backend/src/transactions/order-expiry.ts).
2. Для `POST /payment/webhook` проверьте подпись, тип покупки, сумму, валюту и идентификатор счёта. Только `finished` даёт основание для начисления NOWPayments. Под блокировкой сохраните единственный переход к одобренному состоянию и изменение баланса. Повтор или запоздалый статус не должен отменять результат.
3. При пропущенном callback проследите [сверку](../../apps/backend/src/payment/payment-reconciliation.service.ts). Для `GET /billing/purchases/:id/invoice` отдельно проверьте владельца покупки. Реквизиты плательщика привязаны к владельцу. Список покупок отдаётся частями: `before` и `limit` в запросе, `nextBefore` в ответе.

[Подписки организации](../../apps/backend/src/billing/org-billing.controller.ts) имеют собственный Stripe webhook и учёт мест. Сверяйте условия по [Stripe-тестам](../../apps/backend/src/billing/stripe-billing.service.spec.ts).

[Повторы и гонки](../../apps/backend/src/payment/payment.service.spec.ts) · [Реквизиты](../../apps/backend/src/billing/billing.spec.ts) · [Счета](../../apps/backend/src/invoices/invoices.service.spec.ts) · [Проверки провайдера](../payments-launch-checklist.md)
