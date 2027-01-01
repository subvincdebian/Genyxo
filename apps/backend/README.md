# Genyxo API

NestJS, Fastify, Socket.IO, TypeORM, Redis and BullMQ. Commands are run from the repository root after [environment setup](../../docs/local-development.md).

## Running and checking

For local MySQL, check the address, database and user in `apps/backend/.env`. With local Compose, use port 3307 from the host, and the service port 3306 inside the network. For Redis, the corresponding ports are 6380 and 6379.

```sh
pnpm --filter @genyxo/db --filter @genyxo/contracts build
pnpm run migration:show
pnpm run db:migrate
pnpm run start:dev
```

By default the API listens on 3000. Before applying migrations, make sure you are connected to your own local database. For another driver, first check the [runner limitations](../../docs/architecture.md).

In this workspace, `scripts/docker-live.ps1` runs `db:migrate` before starting the API only for the local MySQL service at `mysql:3306/genyxo`. TypeORM schema synchronization stays off. If a migration finds an existing column, back up the database and compare its schema with `typeorm_migrations` before retrying. Check `/api/profile` and `/api/chat/workspace` after signing in, since liveness alone does not exercise session verification.

## Change map

- [Modules](src) contain controllers, services, DTOs and guards. Check the permission for a specific resource separately from the DTO.
- Create [migrations](src/database/migrations) with `pnpm --filter subscription-api-backend run migration:generate src/database/migrations/Name`. Check the SQL, existing data, indexes and compatibility with the previous application. The [runner](src/database/runner.ts) uses a dedicated connection for locking.
- Check [queues](src/queues) for redelivery. [Temporal](../workers/src/worker.ts) runs as a separate process.
- [Integration tests](test) require isolated services. The [check matrix](../../CONTRIBUTING.md) includes unit, build and e2e.
- To change HTTP, update the [web contract](../../docs/architecture.md) with the command `pnpm run contracts:sync`.

The [root vercel.json](../../vercel.json) describes two services. Check databases, persistent workers and migrations against the [release guide](../../DEPLOYMENT.md).

## PostgreSQL

Use a separate empty PostgreSQL 13+ database with the public schema and a direct connection or session pooling. At least two available connections are needed. Set `DB_TYPE=postgres` and the parameters `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, or a dedicated PostgreSQL `DATABASE_URL`. Exclude conflicting settings. Check the target DB before running.

After the build, run `pnpm run migration:show`, then `pnpm run db:migrate:prod`. The [PostgreSQL list](src/database/postgres-migrations.ts) includes the initial schema, the index check and the organisation migration with RLS. For new changes, add migrations in `src/database/postgres`. A rerun on an up-to-date schema must execute zero migrations. The lock wait is set by `MIGRATION_LOCK_TIMEOUT_SECONDS`, from 5 to 600 seconds, default 60.

The initial schema is intended for a new installation. An existing database without the corresponding history requires a separate reconciliation of schema and data. Data is not transferred from MySQL. To roll back the initial schema, restore a verified backup.

Before serving traffic, check access with a role without BYPASSRLS. The policies require `app.current_org_id` in the current transaction. Ordinary repository calls without organisation context may lose visibility of keys and reject the audit write. Successful migrations do not confirm that these scenarios are ready.

### Migration integration test

After `pnpm run backend:build`, prepare an empty local DB `genyxo_migration_test`. The owner must be a separate user without superuser and BYPASSRLS. Pass `PGHOST=127.0.0.1`, `PGDATABASE=genyxo_migration_test`, `PGPORT`, `PGUSER` and `PGPASSWORD` through the environment. From the repository root, run `node --test apps/backend/scripts/test-postgres-migrations.mjs`.

The test holds the lock until timeout, applies the migrations twice and checks organisation visibility in two contexts. The schema remains in the test DB. The next run requires a new empty database.
