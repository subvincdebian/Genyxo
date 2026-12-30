# API boundaries

First identify the entry process using the [routing diagram](../architecture/data-flow.md). A matching path on different services does not guarantee the same contract.

| Boundary         | Entry point                                                                                                 | What to verify                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Web → Nest       | [Proxy](../../apps/web/src/fsd/shared/server/backend-proxy.ts), [bootstrap](../../apps/backend/src/main.ts) | Removal of the /api prefix, version, credentials, status and response headers               |
| SDK → Go         | [Client](../../packages/sdk/src/client.ts), [Go routes](../../apps/ai-gateway/internal/httpapi/server.go)   | Message format, key authorization, errors and stream completion                             |
| SSE and realtime | [SDK parser](../../packages/sdk/src/sse.ts), [process boundaries](../architecture/services.md)              | Fragments split across a UTF-8 boundary, cancel, retry, disconnect and subscription cleanup |
| External event   | [Payments](../domains/billing.md), [integrations](../domains/integrations.md)                               | Signature, authority, retry key and the result of a partial failure                         |

[The OpenAPI generation procedure](../architecture.md) differs for Nest and contracts. For a DTO change, check the generated diff, the actual status and the errors of the previous client. For streaming, check the first fragment and the terminal event separately. Static matches in the [graph](../graphs/README.md) do not verify middleware or environment routing.
