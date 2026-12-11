import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Client, Connection, ScheduleOverlapPolicy } from "@temporalio/client";
import type { Schedule } from "../chat/scheduled/schedule";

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

  private toTemporalCalendarSpec(schedule: Schedule) {
    const [hourStr, minuteStr] = schedule.time.split(":");
    const hour = Number(hourStr) || 0;
    const minute = Number(minuteStr) || 0;

    if (schedule.repeat === "once") {
      const [year, month, dayOfMonth] = schedule.date.split("-").map(Number);
      return { year, month, dayOfMonth, hour, minute };
    }
    if (schedule.repeat === "daily") {
      return { hour, minute };
    }
    if (schedule.repeat === "weekdays") {
      return {
        dayOfWeek: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"],
        hour,
        minute,
      };
    }
    if (schedule.repeat === "weekly") {
      const [y, m, d] = schedule.date.split("-").map(Number);
      const days = [
        "SUNDAY",
        "MONDAY",
        "TUESDAY",
        "WEDNESDAY",
        "THURSDAY",
        "FRIDAY",
        "SATURDAY",
      ];
      const dow = days[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
      return { dayOfWeek: dow, hour, minute };
    }
    // monthly
    const dayOfMonth = Number(schedule.date.split("-")[2]) || 1;
    return { dayOfMonth: Math.min(28, Math.max(1, dayOfMonth)), hour, minute };
  }

  async upsertTaskSchedule(
    taskId: number,
    userId: number,
    schedule: Schedule,
    timezone: string,
    status: "active" | "paused" | "completed",
  ): Promise<void> {
    const client = await this.getClient();
    const id = this.scheduleId(taskId);
    const calendar = this.toTemporalCalendarSpec(schedule);
    const spec = {
      calendars: [calendar as any],
      timezone,
    };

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
