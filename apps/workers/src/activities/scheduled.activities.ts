import { Context } from "@temporalio/activity";
import type { ScheduledTaskOutput } from "../shared/types";

const BACKEND_URL = process.env.BACKEND_INTERNAL_URL || "http://localhost:3000";
const INTERNAL_TOKEN = process.env.INTERNAL_WORKER_TOKEN || "";

export async function executeScheduledTaskRun(input: {
  taskId: number;
  userId: number;
  scheduleId: string;
  triggeredAt: string;
  triggerMode?: "manual";
}): Promise<ScheduledTaskOutput> {
  Context.current().heartbeat({ taskId: input.taskId });

  const response = await fetch(
    `${BACKEND_URL}/internal/workers/scheduled/execute`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(INTERNAL_TOKEN ? { "x-worker-token": INTERNAL_TOKEN } : {}),
        "x-idempotency-key": `scheduled:${input.taskId}:${input.triggeredAt}`,
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(240_000),
    },
  );

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Scheduled task ${input.taskId} execution failed (${response.status}): ${text.slice(0, 200)}`,
    );
  }

  return (await response.json()) as ScheduledTaskOutput;
}
