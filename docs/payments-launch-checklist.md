# NOWPayments payments: pre-launch check and alerts

A document for whoever turns on payment acceptance or changes gateway settings.
Code: `apps/backend/src/payment`, `apps/backend/src/alerts`.

See [deployment](../DEPLOYMENT.md) and [redelivery checks](../CONTRIBUTING.md). The sections with an alert and a purchase require permission for an external action. Keep sandbox and production keys, accounts and webhook URLs separate. Include anonymised event identifiers and the balance change in the report.

## 1. Backend environment variables

| Variable                                                 | Purpose                                                                                                                                                                                             | Required             |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `NOWPAYMENTS_API_URL`                                    | `https://api.nowpayments.io/v1/invoice` (sandbox: `https://api-sandbox.nowpayments.io/v1/invoice`)                                                                                                  | yes                  |
| `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET`          | API key and IPN signing secret from the dashboard                                                                                                                                                   | yes                  |
| `NOWPAYMENTS_IPN_URL`                                    | public address `…/payment/webhook`; NOWPayments cannot reach localhost                                                                                                                              | yes                  |
| `NOWPAYMENTS_EMAIL`, `NOWPAYMENTS_PASSWORD`              | dashboard sign-in for reconciling orders that received no IPN at all                                                                                                                                | recommended          |
| `CRON_SECRET`                                            | ≥ 16 characters; Vercel Cron calls `GET /payment/reconcile` with `Authorization: Bearer …`                                                                                                          | on Vercel            |
| `NOWPAYMENTS_RECONCILE`, `NOWPAYMENTS_RECONCILE_MINUTES` | reconciliation timer in a persistent backend (`off` turns it off), 5 minutes by default                                                                                                             | no                   |
| `ALERT_TELEGRAM_BOT_TOKEN`, `ALERT_TELEGRAM_CHAT_ID`     | bot (via @BotFather) and team chat for alerts                                                                                                                                                       | at least one channel |
| `ALERT_EMAIL`                                            | address for alerts (through the already configured SMTP)                                                                                                                                            | at least one channel |
| `SENTRY_DSN`                                             | alerts also go to Sentry as `error`/`warning` events                                                                                                                                                | no                   |
| `ALERT_DEDUPE_MINUTES`, `ALERT_ENVIRONMENT`              | window for merging repeats (15 min) and environment label                                                                                                                                           | no                   |
| `INVOICE_SELLER_NAME`, `INVOICE_SELLER_ADDRESS`          | seller legal entity and address (lines separated by `\|`) on the invoice                                                                                                                            | yes, before launch   |
| `INVOICE_SELLER_TAX_ID`, `INVOICE_SELLER_REGISTRATION`   | seller tax and registration number                                                                                                                                                                  | if present           |
| `INVOICE_SELLER_EMAIL`, `INVOICE_PREFIX`                 | address for invoice questions and series prefix (`GX` → `GX-2026-000001`)                                                                                                                           | no                   |
| `INVOICE_BUYER_ERASURE`                                  | `true` turns on erasure of buyer data from invoices of deleted accounts: 10 years for the EU and unknown country, 6 years for the rest. Turn on only after the accountant answers about the periods | no                   |
| `INVOICE_TAX_NOTE`                                       | tax note under the totals (VAT exemption, reverse charge); the accountant provides the text                                                                                                         | on accountant advice |

Vercel Cron reconciles payments once a day (`0 4 * * *`): the Hobby plan does not allow more often,
otherwise the deploy fails. Frequent reconciliation (every 5 minutes) is done by the timer
of a persistent backend; on the Pro plan the schedule in `vercel.json` can be `*/5 * * * *`.

After setting up the channels, send a test alert in the [team portal](domains/admin.md),
"System" section. The response shows which channels are configured and whether
the message reached each one.

## 2. Sandbox run

The sandbox checks the integration in a test environment. Agree the control purchase from section 3 separately.

1. Register at `account-sandbox.nowpayments.io`, specify a payout
   wallet, create an API key and IPN secret.
2. Start the backend with sandbox variables (`NOWPAYMENTS_API_URL`,
   `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET`) and a public
   `NOWPAYMENTS_IPN_URL`. Locally a tunnel works, for example
   `cloudflared tunnel --url http://localhost:3000`, then
   `NOWPAYMENTS_IPN_URL=https://<tunnel address>/payment/webhook`.
3. Create a test account in the application and confirm the email.
4. Set `E2E_EMAIL`, `E2E_PASSWORD` and `NOWPAYMENTS_SANDBOX_API_KEY` through a protected environment for all three runs. The [script](../apps/backend/scripts/nowpayments-sandbox-e2e.mjs) uses `APP_URL=http://127.0.0.1:3001` by default. Check that this address leads to the test backend through the web proxy.

   ```bash
   cd apps/backend
   pnpm run e2e:nowpayments-sandbox --case success
   pnpm run e2e:nowpayments-sandbox --case partially_paid
   pnpm run e2e:nowpayments-sandbox --case fail
   ```

   The script checks: the invoice is created in the sandbox, a repeated click
   returns the same invoice, the order reaches `APPROVED` / `PARTIALLY_PAID` /
   `DECLINED` through our backend.

5. For `success`, additionally check the receipt email and the log
   `GET /staff-api/transactions/<id>/payment-events`: signature is valid, outcome
   `APPLIED`, the right number of credits added.

## 3. Control purchase in production

Done by an employee with their own wallet and their own account on the site; the
cheapest package (Start AI, $3.99).

1. Buy the package the usual way through the site and pay with cryptocurrency.
2. Make sure the payment screen went through the phases "Payment sent → Network
   confirmation → Credits added", the balance grew by 750, the receipt email arrived,
   the receipt appeared in the profile.
3. The order log must have IPNs `waiting → confirming → finished` with
   `signatureValid = 1` and outcome `APPLIED`; there must be no alerts.
4. If the credits did not arrive within 15 minutes but NOWPayments shows
   `finished`: check `NOWPAYMENTS_IPN_URL` and the log (`BAD_SIGNATURE` means
   a wrong `NOWPAYMENTS_IPN_SECRET`). Reconciliation will still add the credits and
   send an `ipn-missed` alert.

## 4. Invoices

- An invoice is issued automatically at the moment credits are added and
  attached as a PDF to the receipt email. This is the only email about the payment:
  the "Payment successful" notification stays only inside the site.
- The number `<prefix>-<year>-<6 digits>` is sequential without gaps within a year:
  the counter in `invoice_sequences` is locked and incremented in the same
  transaction as the invoice write, so a failure rolls back the number too.
- The buyer is taken from the payment profile at the time of issue (company,
  full name, address, tax number) and stored encrypted. An issued invoice
  does not change; a correction is only a new document (credit note).
- Orders paid before launch get an invoice on first download from
  the profile, with that day's issue date and the order date.
- Numbering check: `GET /staff-api/invoices/audit` gives `ok: true`, empty
  `missing`. PDF of any order: `GET /staff-api/transactions/<id>/invoice`.
- The tax rate is currently 0 with the `INVOICE_TAX_NOTE` note. Whether VAT
  payer registration is needed and at what rate is decided by the accountant.

## 5. Alert catalogue

| Key                            | Severity | What it means                                                        | What to do                                                       |
| ------------------------------ | -------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `nowpayments-invoice`          | critical | NOWPayments did not create an invoice; the buyer sees an error       | NOWPayments status, API key, `http status` in the alert          |
| `ipn-bad-signature`            | warning  | webhook with a wrong signature                                       | one-off: someone's probe; many: check `NOWPAYMENTS_IPN_SECRET`   |
| `ipn-mismatch:<id>`            | critical | signed webhook did not match the order by price, currency or invoice | review the order log; no credits were added                      |
| `ipn-unknown-order`            | warning  | signed webhook about a nonexistent order                             | usually test invoices from the dashboard                         |
| `payment-apply-error:<source>` | critical | error on our side when applying a status                             | backend logs, DB state; reconciliation will retry                |
| `ipn-missed:<id>`              | warning  | reconciliation added the credits, the IPN did not arrive             | check availability of `/payment/webhook`                         |
| `reconcile-errors`             | warning  | reconciliation could not reach NOWPayments                           | NOWPayments status, network                                      |
| `reconcile-no-credentials`     | warning  | `NOWPAYMENTS_EMAIL/PASSWORD` not set (once a day)                    | set the variables                                                |
| `nowpayments-login`            | warning  | dashboard sign-in for reconciliation failed                          | check login and password                                         |
| `invoice-issue`                | critical | invoice not issued after payment (credits added)                     | backend logs; the invoice is issued on download from the profile |

Repeats of one key are merged: one message per window, and the next one
reports how many similar events happened in between. Alerts contain only
order numbers, statuses and reasons, without keys, tokens or buyer
contacts.
