# Team portal

[Backend domains](README.md)

The team's workplace: metrics, people, payments, support requests, log and service status. Chat content is not shown in the portal. Code: [roles and sign-in](../../apps/backend/src/staff), [metrics](../../apps/backend/src/metrics), [people and payments](../../apps/backend/src/admin), [screens](../../apps/web/src/fsd/pages/admin).

## Address

The `ADMIN_HOST` variable sets a separate address, for example `admin.example.com`: the name only, without `https://` and a path. Both the site and the API need the same value.

1. In DNS, add a record for this name pointing to the same site (`CNAME` or `A`, as for the main domain).
2. On the site hosting, connect the name as one more domain and wait for the certificate. If your own proxy sits in front of the site, add the name to `server_name` and pass the original `Host`.
3. Set `ADMIN_HOST` for the site and API and restart both.
4. Check: the sign-in opens at the new address, and on the main one `/admin` and `/dashboard` respond with the regular 404 page.

Only the portal's sections, sign-in, `/api`, `/auth` and the site files work at the portal address. Search engines do not index it, responses are not cached. Without `ADMIN_HOST`, the portal responds at `/admin` to team members, and others get a 404 there. A hidden address does not replace a permission check: every API route checks the rights.

A session belongs to one address. An account menu item moves the sign-in to the portal through a one-time link, direct sign-in uses the same password and the code from the email.

## Roles

Rights are described by a single map in [staff-roles.ts](../../apps/backend/src/staff/staff-roles.ts). A new route without a specified right is closed.

| Role          | What is available                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| Owner         | Everything, including other owners, administrators and the daily AI spend limit                             |
| Administrator | Everything except managing owners and administrators and changing the spend limit                           |
| Finance       | Revenue, prices, payments, invoices, credits. Only the name and email of people are visible                 |
| Support       | Support requests, a person's card without payments, a gift of up to 500 credits at a time and 2,000 per day |
| Analyst       | All summary metrics and their export, without personal data                                                 |
| Investor      | One page: growth, returning people, revenue, margin. No names or lists, groups of up to 5 people are hidden |

The last active owner cannot be removed, demoted, suspended or deleted together with the account. A role change ends the person's portal sessions. On upgrading to this version, the administrator with the lowest number becomes the owner, the others remain administrators.

## Second step

At first sign-in, a person adds a key to an authenticator app and receives 10 one-time backup codes. A code opens the portal for 12 hours for this sign-in. Changing roles, credits, payments, access, limits and exports ask for a new code if the last one was entered more than 15 minutes ago. An owner can reset the second step for another person, this remains in the log.

## Metrics

A day is counted in UTC. A comparison takes the previous interval of the same length. Closed days are computed by weekly maintenance or when a report first needs them, the current day is computed immediately and stored for a minute.

| Metric                | Definition                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------- |
| DAU, WAU, MAU         | Distinct people who used the service over 1, 7 and 30 days. DAU for a period is averaged |
| DAU / MAU             | Share of daily actives among monthly actives                                             |
| Activation            | Share of new accounts with a first message within 24 hours                               |
| Retention             | Share of accounts created in one week that are active in each following week             |
| Gross and net revenue | Paid orders of the period; net excludes refunds. Payment system fees are not deducted    |
| Conversion            | Share of payers among actives for the period                                             |
| ARPU, ARPPU           | Net revenue per active and per paying person                                             |
| AI cost               | Estimate: the provider price, if it reported one, otherwise tokens by the price table    |
| Gross margin          | Net revenue minus AI cost. Hosting and fees are not included                             |

Credits are sold as one-time purchases, so MRR, ARR and subscription churn are not computed. Data that did not exist before is not restored: the portal states from which date a metric is collected. The creation date of old accounts is taken from the first known event, the rest are counted as "before tracking began". Activity records are kept for 400 days and contain only the day, the person and the surface: site, Desktop or API.

## AI spend limit

`AI_DAILY_SPEND_LIMIT_USD` and `AI_DAILY_ACCOUNT_SPEND_LIMIT_USD` set the initial values in dollars per UTC day, an empty value turns the limit off. The owner changes them in the "System" section, the saved value takes precedence over the variables. At 80% and 100% the team gets an alert. At 100% free responses stop until midnight UTC, accounts with a balance keep working.

## Checking changes

- The "route × role" matrix: [staff-matrix.spec.ts](../../apps/backend/src/staff/staff-matrix.spec.ts). Add a new route to it.
- Second step, owners, sign-in transfer: [staff-security.spec.ts](../../apps/backend/src/staff/staff-security.spec.ts), [totp.spec.ts](../../apps/backend/src/staff/totp.spec.ts).
- Formulas and hiding of small groups: [product-metrics.spec.ts](../../apps/backend/src/metrics/product-metrics.spec.ts), [ai-usage.spec.ts](../../apps/backend/src/metrics/ai-usage.spec.ts).
- Screens and addresses: [admin.spec.ts](../../apps/web/tests/admin.spec.ts), [support.spec.ts](../../apps/web/tests/support.spec.ts).
