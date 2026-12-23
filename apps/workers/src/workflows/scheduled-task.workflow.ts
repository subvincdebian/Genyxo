import { proxyActivities } from "@temporalio/workflow";
import type * as scheduledActivities from "../activities/scheduled.activities";
import type { ScheduledTaskInput, ScheduledTaskOutput } from "../shared/types";

const activities = proxyActivities<typeof scheduledActivities>({
  startToCloseTimeout: "5 minutes",
  retry: {
    initialInterval: "5s",
    backoffCoefficient: 2,
    maximumInterval: "1 minute",
    maximumAttempts: 3,
  },
});

/**
 * Executed by native Temporal Schedules (timezone-aware, deduplicated by Temporal).
 */
export async function ScheduledTaskWorkflow(
  input: ScheduledTaskInput,
): Promise<ScheduledTaskOutput> {
  const result = await activities.executeScheduledTaskRun({
    taskId: input.taskId,
    userId: input.userId,
    scheduleId: input.scheduleId,
    triggeredAt: input.triggeredAt || new Date().toISOString(),
    // Preserve the exact historical activity input for existing workflow histories.
    ...(input.triggerMode === "manual"
      ? { triggerMode: input.triggerMode }
      : {}),
  });
  return result;
}
