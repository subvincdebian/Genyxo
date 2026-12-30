# Failure analysis

[Readiness signals](../operations/README.md) · [Routes](../architecture/data-flow.md) · [Deployment](../../DEPLOYMENT.md)

Start by reading the signals and the time of the last change. For actions affecting users, data or publication, get the environment owner's permission. If data disclosure is suspected, follow the [private procedure](../../SECURITY.md).

## Process alive, API unavailable

1. Compare `/nginx-health`, `/health/liveness` and `/health/readiness`. If ingress and a direct request differ, check the upstream, port and protocol.
2. On `down` for SQL or Redis, check dependency availability, connection exhaustion and the time of access rotation without printing variable values.
3. After recovery, repeat the check outside the cache window and read an allowed test object. On an incompatible schema, give the migration owner the application version and the last applied migration.

## SSE breaks or starts over

1. Clarify the path and process. Compare the time to the first fragment directly and through ingress. Check buffering, timeout and replica change.
2. For Go Gateway, match stream and event identifiers with the [storage limits](../../apps/ai-gateway/internal/config/config.go). Check whether process memory or Redis is selected.
3. On a test stream, resume reading from the last position. Make sure there are no gaps, duplicated text or repeated charge. With a doubtful payment result, rule out automatic resending.

## Background job hung

Determine the mechanism from [ADR 0004](../adr/0004-workers.md). For BullMQ, check queue pause, the active consumer and the attempt history. For Temporal, match the namespace, task queue, workflow and last activity with the [API](../../apps/backend/src/temporal/internal-workers.controller.ts) response. Before retrying, find confirmation of the previous effect at the provider and in storage. If the effect is unknown, hand it over for reconciliation. The recovery criterion is a completed operation without a repeated effect and a shrinking waiting queue.

## Agent tool unavailable

On 401, check that the service secret version matches at sender and receiver. On 503 from the sandbox, compare occupancy and the number of slots. On an isolation failure, stop using the affected executor until the restrictions are checked. For the browser, repeat a safe opening in a new test session and make sure old data is not visible. A network policy refusal and a confirmation request require separate analysis.

## Public status is stale

Compare the snapshot time and the [last phase of the workflow](../../.github/workflows/status-page.yml). Separate probe error, history restore, JSON write and Pages publication. Check whether the previous history was kept in the artifact. Until the next publication, check the incident against internal signals. After an allowed release, compare the published snapshot with the artifact and what the page shows.
