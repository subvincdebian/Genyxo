# Backend domains

Choose a scenario and open only the corresponding section. Routes are given relative to NestJS. To check a specific test from the root, pass the path relative to backend, for example `pnpm --filter subscription-api-backend run test --runInBand src/payment/payment.service.spec.ts`. Test links show the nearest examples. The additional scenarios in the sections serve as check criteria.

| Scenario                                                         | Directories                                                                                                                                                                                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Account and sessions](authentication.md)                        | [auth](../../apps/backend/src/auth), [users](../../apps/backend/src/users), [profile](../../apps/backend/src/profile), [account-data](../../apps/backend/src/account-data), [email](../../apps/backend/src/email)     |
| [Purchases, credits and invoices](billing.md)                    | [billing](../../apps/backend/src/billing), [payment](../../apps/backend/src/payment), [transactions](../../apps/backend/src/transactions), [invoices](../../apps/backend/src/invoices)                                |
| [Conversations, models and workspace](chat.md)                   | [chat](../../apps/backend/src/chat)                                                                                                                                                                                   |
| [Organizations, access and enterprise sign-in](organizations.md) | [organizations](../../apps/backend/src/organizations), [enterprise-auth](../../apps/backend/src/enterprise-auth), [compliance](../../apps/backend/src/compliance)                                                     |
| [Connections and external actions](integrations.md)              | [integrations](../../apps/backend/src/integrations)                                                                                                                                                                   |
| [Administration, audit and support requests](operations.md)      | [admin](../../apps/backend/src/admin), [staff](../../apps/backend/src/staff), [audit](../../apps/backend/src/audit), [support](../../apps/backend/src/support), [notifications](../../apps/backend/src/notifications) |
| [Background operations and storage](execution.md)                | [queues](../../apps/backend/src/queues), [temporal](../../apps/backend/src/temporal), [database](../../apps/backend/src/database), [common](../../apps/backend/src/common)                                            |
| [Analytics and service health](observability.md)                 | [analytics](../../apps/backend/src/analytics), [health](../../apps/backend/src/health), [metrics](../../apps/backend/src/metrics), [alerts](../../apps/backend/src/alerts)                                            |

The team portal, roles and metrics are described [separately](admin.md).

[Architecture](../architecture.md) · [Documentation map](../README.md)
