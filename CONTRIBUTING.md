# Preparing a change

[Local environment](docs/local-development.md) · [Agents](AGENTS.md) · [Decisions](docs/adr/README.md)

Run commands from the repository root. First reproduce the problem, then add a minimal test and verify the fix. When changing a shared package, include its consumers.

| Area       | Commands                                                                                                  | Additional evidence                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Markdown   | `pnpm docs:check`, `git diff --check`, `pnpm exec prettier --check path.md`                               | Check links, path letter case, script names and new files outside the diff                                                      |
| Workspace  | `pnpm run check:repository`                                                                               | If the lockfile does not match, identify the importer that changed                                                              |
| Web        | `pnpm run web:check`, `pnpm run web:build`, `pnpm run test:web`                                           | Install Chromium with `pnpm --filter genyxo-frontend exec playwright install chromium`. Record skipped items and occupied ports |
| API        | `pnpm run backend:lint`, `pnpm run backend:typecheck`, `pnpm run backend:test`, `pnpm run backend:build`  | Run `pnpm run test:e2e` with isolated test DB and Redis                                                                         |
| Clients    | `pnpm --filter @genyxo/sdk check`, `pnpm --filter @genyxo/cli check`, `pnpm --filter genyxo-vscode check` | Check that the previous client is compatible with the new response                                                              |
| Deployment | `pnpm run check:compose`, `pnpm run test:tooling`                                                         | Rendering Helm requires a local installation. Separately confirm the rollout in a permitted environment                         |

For a cross-cutting change, use `pnpm run lint`, `pnpm run typecheck`, `pnpm test`, `pnpm run build`. Turbo runs only existing tasks. Web has a separate script, `test:browser`.

When changing the source structure, run `pnpm docs:generate`, check the diff of the [overview](docs/graphs/overview.md) and run `pnpm architecture:check`. The detailed JSON stays local. For a new service or domain, update the [reading routes](docs/agents/task-routing.md) and the corresponding index.

## Compatibility

1. For HTTP, compare the old and new JSON, nullable and optional fields, error codes and authorization. Perform the [synchronization](docs/architecture.md). For SSE, check partial response, cancellation, disconnect and reconnection.
2. For a migration, check a clean DB and an upgrade of a copy of the previous schema. First expand the schema, then switch writes and reads. Remove old fields after the rollback window ends. Check data restoration separately from application rollback.
3. For an asynchronous effect, reproduce redelivery of one event and concurrent attempts. Verify the final balance, the number of records and the external effect.
4. For a new permission, check a missing session, another organisation, a revoked permission and successful access. Make sure the response and the cache do not expose other people's data.

## Before review

In the description, state the scenario before and after, the affected contracts, check results and the remaining risk. For a published package, prepare a [changeset](.changeset/README.md). When changing a shared decision, add an [ADR](docs/adr/README.md). If you discover a vulnerability, use the [private channel](SECURITY.md).
