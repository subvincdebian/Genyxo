# ADR 0004 · Long-running tasks

Status: retrospective record based on the implementation. [Decision register](README.md)

## Context

The life cycle of an HTTP request is limited, while background operations require separate failure handling.

## Decision

The [Temporal worker](../../apps/workers/src/worker.ts) runs separately. The [backend queues](../../apps/backend/src/queues) use BullMQ. For serverless, check the availability of each handler separately.

## Consequences

A single HTTP deployment does not automatically start both systems. Moving a task between them can cause gaps and repeated processing.

## Check and review

Verify the namespace and task queue, check the active consumer, retry after interruption and the absence of a double effect. When moving a task, decide when the old producer stops and how the rest of the queue is processed.
