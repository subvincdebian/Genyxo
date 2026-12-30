# Dependency boundaries

[Decisions](../adr/README.md) · [API contracts](../architecture.md) · [Services](services.md)

| Change            | Boundary                                                           | Check                                                                                                             |
| ----------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Shared package    | Public package exports and dependencies in the consumer's manifest | Trace all direct consumers, build them with the new version                                                       |
| Web               | [FSD layer rules](../../apps/web/docs/styles.md)                   | Check `pnpm run web:lint` and separately transitions, CSS and state                                               |
| HTTP or SSE       | DTO, statuses, error format, stream completion                     | Compare [both generation paths](../architecture.md), check the previous client and the real route through ingress |
| Temporal          | Workflow name, queue, activity data and the Nest handler           | Check already running executions and the behaviour of an old worker with the new API                              |
| Table             | Driver, transaction, migration and role rights                     | Verify the [DB instructions](../../apps/backend/README.md) and check reading by the old application               |
| External executor | Service authentication, network restrictions and input data        | Check refusal without a token, session isolation and service unavailability                                       |

Static imports do not show routing through nginx, event subscriptions, access to a shared table or service selection by environment variable. To assess impact, supplement the consumer list by searching the other processes for the event, route or table identifier. When the boundary itself changes, write an [ADR](../adr/README.md).
