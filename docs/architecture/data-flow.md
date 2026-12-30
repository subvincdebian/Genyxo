# Request and data path

[Context](system-context.md) · [Services](services.md) · [Failure analysis](../runbooks/README.md)

## Choosing the process

In [nginx](../../nginx/conf.d/default.conf) the match order matters. For a specific incident, check the actual ingress and the domain in use.

| Path                                                    | Destination in nginx                          |
| ------------------------------------------------------- | --------------------------------------------- |
| `/api/*`, `/auth/*`                                     | Next.js and the corresponding server handlers |
| `/socket.io/*`                                          | Separate NestJS upstream with `ip_hash`       |
| `/v1/messages`, `/v1/chat/completions`, `/v1/streams/*` | Go AI Gateway                                 |
| Other `/v1/*`, `/payment/*`, `/chat/webhook/video`      | NestJS                                        |

Go also registers `POST /v1/realtime/sessions`. The nginx shown routes this path to NestJS under the general rule. Before connecting a client, establish which process actually receives the request.

## Model response and resumption

1. The [HTTP handler](../../apps/ai-gateway/internal/httpapi/server.go) checks the right to send. The [engine](../../apps/ai-gateway/internal/gateway/engine.go) works with the [provider router](../../apps/ai-gateway/internal/providers/router.go).
2. In streaming mode, the client tracks the identifier of the stream and of the last processed event. Resumption is provided by `GET /v1/streams/{stream_id}/events` with `Last-Event-ID` and a separate read right.
3. The [launch configuration](../../apps/ai-gateway/cmd/ai-gateway/main.go) selects Redis Streams or process memory. After a replica change, the local history may be unavailable. Verify the TTL and the history length limit before automatically retrying generation. Waiting for the provider is bounded by `PROVIDER_HEADER_TIMEOUT` (until the first response) and `PROVIDER_IDLE_TIMEOUT` (between parts), 120 seconds by default. `AI_GATEWAY_MODELS` sets the list for `GET /v1/models`.

## Tool execution

[BrowserService](../../apps/backend/src/chat/agent/browser.service.ts) calls the `/session/{id}/{action}` routes. If the server returned `needsConfirmation`, compare the action, origin and confirmation before continuing. [SandboxService](../../apps/backend/src/chat/sandbox/sandbox.service.ts) hands execution to `/run` of a separate process. For both paths, keep the user check in the API separate from the executor's check of the service token.

## Background processing

For media generation, trace the [workflow](../../apps/workers/src/workflows/media-generation.workflow.ts), [activity](../../apps/workers/src/activities/media.activities.ts) and [internal controller](../../apps/backend/src/temporal/internal-workers.controller.ts). Match reservation, completion and refund for a single operation. Losing the response after a write requires reconciling state before a retry. BullMQ has a [different launch model](../adr/0004-workers.md).
