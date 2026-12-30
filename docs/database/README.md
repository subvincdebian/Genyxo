# Database and migrations

[Run instructions](../../apps/backend/README.md) · [Entity relations](../graphs/overview.md) · [Operations and queues](../domains/execution.md)

| Area             | Source                                                                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Driver selection | [Data source](../../apps/backend/src/database/data-source.ts), [Nest](../../apps/backend/src/app.module.ts)                         |
| MySQL            | [Migration history](../../apps/backend/src/database/migrations)                                                                     |
| PostgreSQL       | [Migration selection](../../apps/backend/src/database/postgres-migrations.ts), [baseline](../../apps/backend/src/database/postgres) |
| Lock             | [Runner](../../apps/backend/src/database/runner.ts), [regression tests](../../apps/backend/src/database/runner.spec.ts)             |
| Tenant context   | [RLS](../../packages/db/src/rls/postgres-rls.ts), [rights](../domains/organizations.md)                                             |

## Release decision

For each supported driver, check the DDL and entity mapping on a real test DB. Verify date types, nullable, FK, unique indexes and default values. Supplement a run from an empty database with an upgrade of a copy of the previous version, a repeat and a concurrent start of the runner.

For a payment event, record the expected effect, the deduplication key and the behaviour on redelivery after commit. For RLS, check reads and writes in two organizations with the application role, without context and after the connection returns to the pool.

Before an irreversible step, confirm restore from a backup and compatibility of the old service. Do not edit an already applied migration. Release details and the migration owner are determined by [deployment](../../DEPLOYMENT.md).
