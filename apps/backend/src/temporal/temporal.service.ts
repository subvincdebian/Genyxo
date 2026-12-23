import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  Client,
  Connection,
  DAYS_OF_WEEK,
  MONTHS,
  ScheduleOverlapPolicy,
  type CalendarSpec,
  type ScheduleSpec,
} from "@temporalio/client";
import { validSchedule, type Schedule } from "../chat/scheduled/schedule";

/** Temporal calendar fields match dates literally; they do not clip month-end. */
export function temporalSupportsSchedule(schedule: Schedule): boolean {
  if (schedule.repeat !== "monthly") return true;
  const day = Number(/^\d{4}-\d{2}-(\d{2})$/.exec(schedule.date.trim())?.[1]);
  return Number.isInteger(day) && day >= 1 && day <= 28;
}

export function assertTemporalScheduleSupported(
  schedule: Schedule,
  timezone?: string,
): void {
  if (!temporalSupportsSchedule(schedule)) {
    throw new BadRequestException(
      "Monthly tasks on days 29–31 are not supported by this scheduler. Choose a day from 1–28.",
    );
  }
  if (timezone !== undefined) taskScheduleSpec(schedule, timezone);
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Resolve the first civil slot exactly; do not advance a gap or pick one side of a fold. */
function exactCalendarStart(wallMs: number, timeZone: string): Date {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  } catch {
    throw new BadRequestException("Unknown time zone");
  }
  const wallAt = (ms: number) => {
    const parts = Object.fromEntries(
      format.formatToParts(ms).map(({ type, value }) => [type, Number(value)]),
    );
    return Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
  };
  const matches = new Set<number>();
  // Probe offsets on both sides of the initial slot and accept exact round trips.
  // Later occurrences follow Temporal's calendar; this is only the start bound.
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = wallMs + hours * HOUR_MS;
    const candidate = wallMs - (wallAt(probe) - probe);
    if (wallAt(candidate) === wallMs) matches.add(candidate);
  }
  if (matches.size !== 1) {
    throw new BadRequestException(
      "The initial time is missing or ambiguous in this time zone. Choose another time.",
    );
  }
  return new Date([...matches][0]);
}

function taskScheduleSpec(schedule: Schedule, timezone: string): ScheduleSpec {
  assertTemporalScheduleSupported(schedule);
  if (!validSchedule(schedule))
    throw new BadRequestException("Invalid schedule");
  const [year, month, dayOfMonth] = schedule.date.trim().split("-").map(Number);
  const [hour, minute] = schedule.time.trim().split(":").map(Number);
  if (year < 100) throw new BadRequestException("Invalid schedule year");
  const wallMs = Date.UTC(year, month - 1, dayOfMonth, hour, minute);
  const weekday = new Date(wallMs).getUTCDay();
  let firstWallMs = wallMs;
  let calendar: CalendarSpec;
  switch (schedule.repeat) {
    case "once":
      calendar = { year, month: MONTHS[month - 1], dayOfMonth, hour, minute };
      break;
    case "daily":
      calendar = { hour, minute };
      break;
    case "weekdays":
      calendar = {
        dayOfWeek: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"],
        hour,
        minute,
      };
      if (weekday === 0 || weekday === 6)
        firstWallMs += (weekday === 0 ? 1 : 2) * DAY_MS;
      break;
    case "weekly":
      calendar = { dayOfWeek: DAYS_OF_WEEK[weekday], hour, minute };
      break;
    case "monthly":
      calendar = { dayOfMonth, hour, minute };
      break;
  }
  return {
    calendars: [calendar],
    timezone,
    startAt: exactCalendarStart(firstWallMs, timezone),
  };
}

export interface TemporalAgentRunInput {
  runId: string;
  userId: number;
  conversationId: number;
  model: string;
  prompt: string;
  maxSteps?: number;
  maxTokens?: number;
  approvalTtlMs?: number;
}

export interface TemporalMediaGenerationInput {
  mediaId: string;
  userId: number;
  conversationId?: number | null;
  kind: "video" | "image" | "music";
  prompt: string;
  model: string;
  aspectRatio?: string;
  cost: number;
  jobId?: string;
  statusUrl?: string;
  responseUrl?: string;
}

export interface TemporalDocumentIngestionInput {
  sourceId: number;
  userId: number;
  projectId: number;
  kind: "file" | "url" | "gdrive" | "notion";
  title: string;
  mimeType?: string | null;
  fileBase64?: string;
  url?: string | null;
  externalId?: string | null;
  maxCharacters?: number;
  maxMemoryMb?: number;
}

@Injectable()
export class TemporalService implements OnModuleDestroy {
  private readonly logger = new Logger(TemporalService.name);
  private connection?: Connection;
  private client?: Client;

  constructor(private readonly config: ConfigService) {}

  get taskQueue(): string {
    return this.config.get<string>("TEMPORAL_TASK_QUEUE") || "genyxo-main";
  }

  get address(): string {
    return this.config.get<string>("TEMPORAL_ADDRESS") || "localhost:7233";
  }

  get namespace(): string {
    return this.config.get<string>("TEMPORAL_NAMESPACE") || "default";
  }

  async getClient(): Promise<Client> {
    if (this.client) return this.client;
    this.connection = await Connection.connect({ address: this.address });
    this.client = new Client({
      connection: this.connection,
      namespace: this.namespace,
    });
    return this.client;
  }

  async onModuleDestroy() {
    if (this.connection) {
      await this.connection.close().catch(() => undefined);
    }
  }

  // ---------- 1. AgentRunWorkflow ----------

  async startAgentRun(input: TemporalAgentRunInput) {
    const client = await this.getClient();
    return client.workflow.start("AgentRunWorkflow", {
      taskQueue: this.taskQueue,
      workflowId: `agent-run-${input.runId}`,
      args: [input],
    });
  }

  async signalAgentDecision(
    runId: string,
    payload: {
      toolCallId: string;
      approved: boolean;
      reason?: string;
      decidedBy?: number;
    },
  ) {
    const client = await this.getClient();
    const handle = client.workflow.getHandle(`agent-run-${runId}`);
    await handle.signal(
      payload.approved ? "humanConfirm" : "humanReject",
      payload,
    );
  }

  // ---------- 2. ScheduledTaskWorkflow (Native Temporal Schedules) ----------

  private scheduleId(taskId: number): string {
    return `genyxo-task-${taskId}`;
  }

  async upsertTaskSchedule(
    taskId: number,
    userId: number,
    schedule: Schedule,
    timezone: string,
    status: "active" | "paused" | "completed",
  ): Promise<void> {
    const spec = taskScheduleSpec(schedule, timezone);
    const id = this.scheduleId(taskId);
    const client = await this.getClient();

    try {
      const handle = client.schedule.getHandle(id);
      await handle.update((prev) => ({
        ...prev,
        spec,
        state: {
          ...prev.state,
          paused: status !== "active",
          note: `Updated by user ${userId}`,
        },
      }));
    } catch {
      await client.schedule.create({
        scheduleId: id,
        spec,
        action: {
          type: "startWorkflow",
          workflowType: "ScheduledTaskWorkflow",
          taskQueue: this.taskQueue,
          args: [{ taskId, userId, scheduleId: id }],
        },
        policies: {
          overlap: ScheduleOverlapPolicy.SKIP,
        },
        state: {
          paused: status !== "active",
          remainingActions: schedule.repeat === "once" ? 1 : undefined,
        },
      });
    }
  }

  async deleteTaskSchedule(taskId: number): Promise<void> {
    const client = await this.getClient();
    const handle = client.schedule.getHandle(this.scheduleId(taskId));
    await handle.delete().catch((err: Error) => {
      this.logger.debug(
        `Schedule delete ignored for task ${taskId}: ${err.message}`,
      );
    });
  }

  /** Pause an existing legacy schedule without replacing its calendar spec. */
  async pauseTaskSchedule(taskId: number): Promise<void> {
    const client = await this.getClient();
    await client.schedule.getHandle(this.scheduleId(taskId)).pause();
  }

  async triggerTaskNow(taskId: number, userId: number): Promise<void> {
    const client = await this.getClient();
    await client.workflow.start("ScheduledTaskWorkflow", {
      taskQueue: this.taskQueue,
      workflowId: `scheduled-task-${taskId}-${Date.now()}`,
      args: [
        {
          taskId,
          userId,
          scheduleId: this.scheduleId(taskId),
          triggeredAt: new Date().toISOString(),
          triggerMode: "manual",
        },
      ],
    });
  }

  // ---------- 3. MediaGenerationWorkflow ----------

  async startMediaGeneration(input: TemporalMediaGenerationInput) {
    const client = await this.getClient();
    return client.workflow.start("MediaGenerationWorkflow", {
      taskQueue: this.taskQueue,
      workflowId: `media-gen-${input.mediaId}`,
      args: [input],
    });
  }

  // ---------- 4. DocumentIngestionWorkflow ----------

  async startDocumentIngestion(input: TemporalDocumentIngestionInput) {
    const client = await this.getClient();
    return client.workflow.start("DocumentIngestionWorkflow", {
      taskQueue: this.taskQueue,
      workflowId: `doc-ingest-${input.sourceId}`,
      args: [input],
    });
  }
}
