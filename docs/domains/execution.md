# Background operations and storage

[Backend domains](README.md)

For BullMQ emails, match the [job name](../../apps/backend/src/queues/queue.constants.ts) with the [processor](../../apps/backend/src/queues/processors/email.processor.ts). When a replica stops, close its resources while keeping the shared queue available. Check a retry after a successful send with a lost acknowledgement, and the absence of a queue in the chosen environment.

For Temporal, start with the [agent launch](../../apps/backend/src/temporal/agent-orchestration.controller.ts), then verify the [worker](../../apps/workers/src/worker.ts) and the [internal calls](../../apps/backend/src/temporal/internal-workers.controller.ts). For reservation, completion and refund, check WorkerTokenGuard, operation identity and competing outcomes. The process token and the user's right to a specific run are checked separately.

The worker receives a knowledge base document by identifier through an internal route, and stores the fragments in parts. Change workflow code through `patched()` and check it by replaying saved history ([test](../../apps/workers/src/workflows/replay.spec.ts)).

Once a day `GET /maintenance/run` deletes the accounts whose promised date has come. Once a week, or the next day after a failed step, the same call also empties the trash, removes old notifications, counts closed days, catches up on chat titles and, once a month, compares our OpenRouter models with its public price list ([price-watch.ts](../../apps/backend/src/metrics/price-watch.ts)). The findings appear under Prices in the admin panel and never change a price by themselves. On Vercel it is called by cron, so `CRON_SECRET` is needed. Run post-response work through [after-response.ts](../../apps/backend/src/common/after-response.ts): without it the server function may stop earlier.

When changing the schema, follow the [migration instructions](../../apps/backend/README.md). Check changes to [Redis](../../apps/backend/src/common/redis-cache.service.ts) keys on user switch and on a second replica.

[Queue shutdown](../../apps/backend/src/queues/queues.module.spec.ts) · [Emails](../../apps/backend/src/queues/processors/email.processor.spec.ts) · [Migration lock](../../apps/backend/src/database/runner.spec.ts) · [Realtime](../../apps/backend/src/common/redis-io.adapter.spec.ts)
