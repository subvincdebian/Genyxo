# Operations and readiness signals

[Deployment](../../DEPLOYMENT.md) · [Services](../architecture/services.md) · [Failure analysis](../runbooks/README.md)

First identify the environment, revision and entry point. Compare the result through ingress with a check of the specific upstream inside an allowed network. Do not publish internal routes for diagnostics.

| Component                                                      | What to observe                                                                                                       | What remains to check                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [nginx](../../nginx/conf.d/default.conf)                       | `/nginx-health`, upstream availability and request statuses                                                           | That the real route matches the intended application                                       |
| [NestJS](../../apps/backend/src/health/health.controller.ts)   | `/health/liveness` answers from the process. `/health/readiness` uses the DB and Redis results cached for 1.5 seconds | `skipped` means skipped. The email queue status does not affect the overall readiness flag |
| [Go Gateway](../../apps/ai-gateway/internal/httpapi/server.go) | `/healthz` answers from the process. `/readyz` checks Redis and reports `degraded` when it is unavailable             | Check the state of the specific provider and SSE completion                                |
| [Browser](../../apps/browser/server.mjs)                       | `/health` returns pool statistics                                                                                     | Availability of an isolated session and control of outbound traffic                        |
| [Sandbox](../../apps/sandbox/server.py)                        | `/health` shows `busy`, `slots` and `isolation`                                                                       | Actual launch of the isolator with the target environment's restrictions                   |
| [Temporal](../../apps/workers/src/worker.ts)                   | Address, namespace, queue and presence of an active worker                                                            | Waiting time, activity retries and the final state of the record in the API                |

## Public status loop

The [workflow](../../.github/workflows/status-page.yml) is scheduled every 15 minutes. It tries to restore the previous JSON, runs `synthetics` in `-once` mode and publishes a GitHub Pages artifact. Check separately the time of a successful run, the [history update](../../apps/synthetics/internal/status/status.go) and the data time in the published snapshot. If the check secrets are not set, a snapshot without checks is published, and the page says "No data yet". The page marks a snapshot older than an hour as stale.

## On-call handover

Record the interval in UTC, revisions, affected scenario, anonymised request identifier, observed status and the next safe action. For data recovery, use the [backup verification plan](../SOC2-CONTROLS.md). For payments, follow the [reconciliation checklist](../payments-launch-checklist.md).
