# Genyxo architecture

[Documentation map](README.md) · [Decisions](adr/README.md) · [Release](../DEPLOYMENT.md)

## Code owners

| Path                                                                                              | Responsibility                                              | Where to start                                                                           |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [apps/web](../apps/web/README.md)                                                                 | Next.js App Router, interface state, server proxy           | [Routes](../apps/web/app), [FSD layers](../apps/web/src/fsd)                             |
| [apps/backend](../apps/backend/README.md)                                                         | NestJS, DTO, access, business operations, HTTP and realtime | [Bootstrap](../apps/backend/src/main.ts), [modules](../apps/backend/src)                 |
| [apps/workers](../apps/workers/src/worker.ts)                                                     | Separate Temporal worker                                    | [Workflows](../apps/workers/src/workflows), [activities](../apps/workers/src/activities) |
| [apps/browser](../apps/browser), [apps/sandbox](../apps/sandbox)                                  | Browser tasks and code execution in separate services       | Check network isolation, tokens and limits before enabling                               |
| [packages/db](../packages/db/src)                                                                 | Shared entities, ledger, RLS                                | [Concurrent operations](../packages/db/src/ledger/ledger.concurrency.spec.ts)            |
| [packages/contracts](../packages/contracts/src)                                                   | Schemas and its own OpenAPI generator                       | [Generator](../packages/contracts/src/generate-openapi.ts)                               |
| [SDK](../packages/sdk/src), [CLI](../packages/cli), [VS Code](../apps/vscode-extension/README.md) | API clients                                                 | [Client](../packages/sdk/src/client.ts), [SSE](../packages/sdk/src/sse.ts)               |
| [UI](../packages/ui), [config](../packages/config)                                                | Components, tokens and shared configuration                 | [Design system](design/README.md)                                                        |

The [workspace](../pnpm-workspace.yaml) includes `apps/*` and `packages/*`. Dependencies are declared in the consumer. The root [scripts](../package.json) coordinate [Turbo](../turbo.json), generation and the local environment. A package being present in the tree does not mean that the process is running.

## Request path

1. App Router selects the page and layout. The feature layer initiates the action. Web calls Nest over HTTP and SSE. Server handlers use `BACKEND_URL`, the browser uses `NEXT_PUBLIC_SOCKET_URL` or the current origin for Socket.IO.
2. On the server, find the controller, guard, DTO and service. Verify rights against the resource owner and the current organization. Client-side role state does not grant permission.
3. In a data operation, trace the TypeORM manager up to the last write. For the ledger, check transaction boundaries and retry handling. For realtime, reconcile state with the server on reconnect.
4. Distinguish BullMQ in the backend from Temporal in a separate process. They have different delivery mechanisms, connections and life cycles. For each operation, find the producer, consumer and launch condition in the chosen environment.

## Two OpenAPI generation paths

| Command from the root         | Input and output                                                                                                                                                                                                                                       | When needed                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| `pnpm run contracts:sync`     | The backend generator creates `apps/backend/dist/openapi.json`. Then openapi-typescript and [sync-openapi](../scripts/sync-openapi.mjs) update [api-schema.d.ts](../apps/web/types/api-schema.d.ts) and [openapi.json](../apps/web/types/openapi.json) | The HTTP contract described in Nest has changed       |
| `pnpm run contracts:generate` | Build of `@genyxo/contracts` and writing `packages/contracts/dist/openapi.json`                                                                                                                                                                        | The API description in the shared package has changed |

Check the diff of both web files and commit them together with the corresponding API change. Assess a change to the shared package separately for the SDK, CLI and extension. Generation does not confirm compatibility of events, authorization or actual responses.

## Storage and operations

The [data source](../apps/backend/src/database/data-source.ts) selects PostgreSQL by `DB_TYPE=postgres` or a URL with the `postgres` prefix. Local Compose uses MySQL. The [runner](../apps/backend/src/database/runner.ts) holds `GET_LOCK` for MySQL or `pg_advisory_lock` for PostgreSQL on a separate connection. The [startup procedure and limitations](../apps/backend/README.md) depend on the engine. Check SQL and isolation policies on the target engine.

[Vercel routing](../vercel.json), [nginx](../nginx), [Kubernetes](../k8s), [Helm](../helm) and [GitOps](../gitops) describe different environment variants. For a specific release, identify the single owner of the rollout and migration. Databases, persistent processes, network policies and backups require their own checks.
