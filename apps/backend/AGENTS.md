# apps/backend

Start with the [domain](../../docs/domains/README.md). Trace controller → guard → DTO → service → repository. Check an API change against the [generators](../../docs/api/README.md), a migration against the [driver](../../docs/database/README.md). For a single spec, use `pnpm --filter subscription-api-backend test --runInBand path`.
