import { BadRequestException } from "@nestjs/common";
import type { Repository } from "typeorm";
import type { ScheduledService } from "../chat/scheduled/scheduled.service";
import type { WorkspaceRecord } from "../chat/workspace/workspace-record.entity";

type WorkerSlot = {
  readonly taskId: number;
  readonly userId: number;
  readonly scheduleId: string;
  readonly triggeredAt: string;
  // Absent means automatic, including all pre-upgrade deliveries.
  readonly triggerMode?: "manual";
};

function positiveId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= 2_147_483_647
  );
}

function readSlot(
  body: unknown,
  idempotencyKey: unknown,
): WorkerSlot & { recordKey: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("Invalid scheduled worker delivery");
  }
  const { taskId, userId, scheduleId, triggeredAt, triggerMode } =
    body as Partial<WorkerSlot>;
  if (
    !positiveId(taskId) ||
    !positiveId(userId) ||
    scheduleId !== `genyxo-task-${taskId}` ||
    (triggerMode !== undefined && triggerMode !== "manual") ||
    typeof triggeredAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(triggeredAt)
  ) {
    throw new BadRequestException("Invalid scheduled worker delivery");
  }
  const at = new Date(triggeredAt);
  const canonical =
    Number.isFinite(at.getTime()) && at.toISOString() === triggeredAt;
  const recordKey = `scheduled:${taskId}:${triggeredAt}`;
  if (!canonical || idempotencyKey !== recordKey) {
    throw new BadRequestException("Invalid scheduled worker idempotency key");
  }
  return { taskId, userId, scheduleId, triggeredAt, triggerMode, recordKey };
}

function uniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "ER_DUP_ENTRY" || code === "23505";
}

/**
 * One start attempt for an authenticated worker delivery, not exactly-once completion.
 * The injected repository is the ordinary injected repository (not a caller's open transaction).
 * Its single insert commits a permanent claim before the service can charge or call a provider.
 * Crash after claim is intentionally fail-closed; never remove the claim or retry automatically.
 */
export async function executeScheduledWorkerDelivery(
  records: Pick<Repository<WorkspaceRecord>, "findOne" | "insert">,
  scheduled: Pick<ScheduledService, "run">,
  body: unknown,
  idempotencyKey: unknown,
) {
  const { taskId, userId, scheduleId, triggeredAt, triggerMode, recordKey } =
    readSlot(body, idempotencyKey);
  const task = await records.findOne({
    where: { id: taskId, userId, kind: "task" },
  });
  if (!task)
    return { taskId, status: "skipped" as const, error: "Task not found" };

  const key = { userId, kind: "scheduled-run" as const, recordKey };
  try {
    // UQ_workspace_owner_key(userId, kind, recordKey) is present in both schemas.
    // No check-then-write, expiry, request-cache eviction, or reset in finally.
    // TypeORM's deep-partial JSON type does not contextually type scalar fields.
    const data: WorkspaceRecord["data"] = {
      taskId,
      scheduleId,
      triggeredAt,
      ...(triggerMode === "manual" ? { triggerMode } : {}),
    };
    await records.insert({ ...key, data });
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    const prior = await records.findOne({ where: key });
    // Do not claim success for another constraint failure or a replica miss.
    if (
      prior?.data?.taskId !== taskId ||
      prior.data.scheduleId !== scheduleId ||
      prior.data.triggeredAt !== triggeredAt
    )
      throw error;
    return {
      taskId,
      status: "skipped" as const,
      error: "Scheduled delivery already claimed",
    };
  }
  let result: Awaited<ReturnType<ScheduledService["run"]>>;
  try {
    result = await scheduled.run(task, triggerMode !== "manual");
  } catch {
    // The slot was committed; do not invite a second attempt after an error
    // whose external effects may already have occurred.
    result = "unconfirmed";
  }
  switch (result) {
    case "recorded":
      return { taskId, status: "completed" as const };
    case "recorded-failure":
      return {
        taskId,
        status: "failed" as const,
        error: "Task recorded a failure",
      };
    case "not-admitted":
      return { taskId, status: "skipped" as const, error: "Task not admitted" };
    case "unconfirmed":
    default:
      return {
        taskId,
        status: "failed" as const,
        error: "Task result unconfirmed",
      };
  }
}
