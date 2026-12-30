import { plainLinks, replaceFences } from "../../common/plain-text";
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "crypto";
import { afterResponse } from "../../common/after-response";
import { Writable } from "stream";
import type { ServerResponse } from "http";
import { In, Repository } from "typeorm";
import { Conversation } from "../conversation.entity";
import { ChatProject } from "../project.entity";
import { WorkspaceRecord } from "../workspace/workspace-record.entity";
import { UsersService } from "../../users/users.service";
import {
  NotificationsService,
  type NotifyInput,
} from "../../notifications/notifications.service";
import { currentModel, PricingService } from "../pricing.service";
import { resolveChatRuntime } from "../chat-runtime";
import {
  assertTemporalScheduleSupported,
  TemporalService,
} from "../../temporal/temporal.service";
import {
  describeSchedule,
  isTimeZone,
  localDate,
  nextRun,
  REPEATS,
  Schedule,
  validSchedule,
  wallClock,
} from "./schedule";

type TaskStatus = "active" | "paused" | "completed";
type TaskNotify = "all" | "errors" | "none";
type Place = { name: string; lat: number; lng: number; address?: string };
type TaskData = {
  title: string;
  prompt: string;
  schedule: Schedule;
  timezone: string;
  status: TaskStatus;
  conversationId: number | null;
  model: string;
  location?: { lat: number; lng: number } | null;
  places?: Place[];
  language?: string;
  nextRunAt: string | null;
  lastRunAt?: string | null;
  lastError?: string | null;
  runs?: number;
  failures?: number;
  history?: TaskRun[];
  runningSince?: string | null;
  runningLease?: string;
  projectId?: number | null;
  newChat?: boolean;
  notify?: TaskNotify;
};
type TaskRun = {
  at: string;
  finishedAt: string;
  status: "ok" | "failed";
  error: string | null;
  cost: number;
  conversationId: number | null;
};
type Input = Record<string, any>;

const DEFAULT_MODEL = "google/gemini-3.6-flash";
/** A run that never finished (a restart mid-run) is retried after this. */
const STALE_RUN_MS = 15 * 60_000;
const MAX_TASKS = 50;
const KEPT_RUNS = 20;
const MAX_FAILURES = 5;

function changesTiming(input: Input) {
  return ["repeat", "time", "date", "inMinutes", "timezone"].some(
    (key) => input[key] !== undefined,
  );
}

/** Plain opening of an answer for a reminder bubble: no Markdown, code or cards. */
export function answerPreview(markdown: string) {
  const text = plainLinks(replaceFences(markdown, " ", true))
    .replace(/[*_#>`~|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return undefined;
  return text.length > 220 ? `${text.slice(0, 217).trimEnd()}…` : text;
}

/** The text of every streamed token in one chunk of the chat's SSE output. */
export function streamedTokens(chunk: string) {
  let text = "";
  for (const line of chunk.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const data = JSON.parse(line.slice(6)) as { token?: unknown };
      if (typeof data.token === "string") text += data.token;
    } catch {
      /* A partial or non-JSON line carries no token. */
    }
  }
  return text;
}

/**
 * Scheduled tasks ("every morning — weather, the drive to work and local
 * news"): kept as workspace records and triggered durably by native Temporal
 * Schedules (timezone-aware, deduplicated across replicas).
 */
@Injectable()
export class ScheduledService {
  private readonly logger = new Logger(ScheduledService.name);

  constructor(
    @InjectRepository(WorkspaceRecord)
    private readonly records: Repository<WorkspaceRecord>,
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    private readonly users: UsersService,
    private readonly pricing: PricingService,
    private readonly moduleRef: ModuleRef,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly temporal?: TemporalService,
  ) {}

  serialize(row: WorkspaceRecord) {
    const data = row.data as TaskData;
    return {
      id: row.id,
      title: data.title,
      prompt: data.prompt,
      schedule: data.schedule,
      summary: describeSchedule(data.schedule),
      timezone: data.timezone,
      status: data.status,
      conversationId: data.conversationId,
      model: data.model,
      hasLocation: Boolean(data.location),
      nextRunAt: data.status === "active" ? data.nextRunAt : null,
      lastRunAt: data.lastRunAt || null,
      lastError: data.lastError || null,
      runs: data.runs || 0,
      failures: data.failures || 0,
      projectId: data.projectId ?? null,
      newChat: Boolean(data.newChat),
      notify: data.notify || "all",
      running: Boolean(data.runningSince),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private async row(userId: number, id: number) {
    const row = await this.records.findOne({
      where: { id: Number(id), userId, kind: "task" },
    });
    if (!row) throw new NotFoundException("Task not found");
    return row;
  }

  async list(userId: number, status?: string) {
    const rows = await this.records.find({
      where: { userId, kind: "task" },
      order: { id: "DESC" },
      take: 200,
    });
    const items = rows
      .map((row) => this.serialize(row))
      .filter((task) => !status || task.status === status);
    return { items, available: true };
  }

  async get(userId: number, id: number) {
    return this.serialize(await this.row(userId, id));
  }

  async history(userId: number, id: number) {
    const runs = ((await this.row(userId, id)).data as TaskData).history ?? [];
    const ids = [
      ...new Set(
        runs.flatMap((run) => (run.conversationId ? [run.conversationId] : [])),
      ),
    ];
    const chats = ids.length
      ? await this.conversations.find({
          where: { id: In(ids), userId },
          select: ["id", "publicId"],
        })
      : [];
    const keys = new Map(chats.map((chat) => [chat.id, chat.publicId]));
    return {
      items: runs.map((run) => {
        const key = run.conversationId ? keys.get(run.conversationId) : null;
        return {
          ...run,
          conversationId:
            run.conversationId && keys.has(run.conversationId)
              ? run.conversationId
              : null,
          link: key ? `/c/${key}` : null,
        };
      }),
    };
  }

  /** The earliest upcoming run, so an open page knows when to look for a new answer. */
  async nextRunAt(userId: number) {
    const { items } = await this.list(userId, "active");
    return (
      items
        .map((task) => task.nextRunAt)
        .filter((value): value is string => Boolean(value))
        .sort()[0] || null
    );
  }

  private text(value: unknown, name: string, max: number) {
    const text = typeof value === "string" ? value.trim() : "";
    if (!text) throw new BadRequestException(`${name} is required`);
    return text.slice(0, max);
  }

  /** Validates and fills a schedule; "inMinutes" becomes a one-off date and time. */
  private schedule(
    input: Input,
    timezone: string,
    previous?: Schedule,
  ): Schedule {
    const now = new Date();
    if (input.inMinutes !== undefined && input.inMinutes !== null) {
      const minutes = Math.round(Number(input.inMinutes));
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 10_080)
        throw new BadRequestException("inMinutes must be 1–10080");
      const at = wallClock(
        new Date(now.getTime() + minutes * 60_000),
        timezone,
      );
      const pad = (value: number) => String(value).padStart(2, "0");
      return {
        repeat: "once",
        date: `${at.year}-${pad(at.month)}-${pad(at.day)}`,
        time: `${pad(at.hour)}:${pad(at.minute)}`,
      };
    }
    const schedule = {
      repeat: input.repeat ?? previous?.repeat ?? "once",
      time: String(input.time ?? previous?.time ?? "09:00").padStart(5, "0"),
      date: String(input.date ?? previous?.date ?? localDate(now, timezone)),
    };
    if (!validSchedule(schedule))
      throw new BadRequestException(
        `Schedule needs repeat (${REPEATS.join(", ")}), time HH:MM and date YYYY-MM-DD`,
      );
    return schedule;
  }

  private location(value: unknown) {
    if (!value || typeof value !== "object") return null;
    const { lat, lng } = value as Input;
    return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
      ? { lat: Number(lat), lng: Number(lng) }
      : null;
  }

  private async destination(userId: number, input: Input) {
    const chosen: Pick<TaskData, "projectId" | "newChat" | "notify"> = {};
    if (input.newChat !== undefined) {
      if (typeof input.newChat !== "boolean")
        throw new BadRequestException("newChat must be a boolean");
      chosen.newChat = input.newChat;
    }
    if (input.notify !== undefined) {
      if (!["all", "errors", "none"].includes(input.notify))
        throw new BadRequestException("notify must be all, errors or none");
      chosen.notify = input.notify;
    }
    if (input.projectId !== undefined) {
      if (input.projectId !== null) {
        const id = Number(input.projectId);
        if (!Number.isSafeInteger(id) || id < 1)
          throw new BadRequestException("Invalid projectId");
        const project = await this.records.manager
          .getRepository(ChatProject)
          .findOne({ where: { id, userId }, select: ["id"] });
        if (!project) throw new NotFoundException("Project not found");
        chosen.projectId = id;
      } else chosen.projectId = null;
    }
    return chosen;
  }

  private async chatFor(
    userId: number,
    data: Pick<TaskData, "title" | "projectId">,
  ) {
    const projectId = data.projectId
      ? ((
          await this.records.manager
            .getRepository(ChatProject)
            .findOne({ where: { id: data.projectId, userId }, select: ["id"] })
        )?.id ?? null)
      : null;
    const chat = await this.conversations.save(
      this.conversations.create({
        userId,
        title: data.title,
        titleSource: "manual",
        titleStatus: "complete",
        ...(projectId ? { projectId } : {}),
      }),
    );
    return chat.id;
  }

  /** Saved places ("@Home", "@Work") the run may route to. */
  private places(value: unknown): Place[] {
    if (!Array.isArray(value)) return [];
    return value
      .filter(
        (place): place is Input =>
          Boolean(place) &&
          typeof place === "object" &&
          typeof place.name === "string" &&
          Number.isFinite(Number(place.lat)) &&
          Number.isFinite(Number(place.lng)),
      )
      .slice(0, 8)
      .map((place) => ({
        name: String(place.name).slice(0, 80),
        lat: Number(place.lat),
        lng: Number(place.lng),
        ...(typeof place.address === "string"
          ? { address: place.address.slice(0, 160) }
          : {}),
      }));
  }

  async create(
    userId: number,
    input: Input,
    defaults: {
      conversationId?: number | null;
      model?: string;
      timezone?: string;
      location?: unknown;
      places?: Place[];
      language?: string;
    } = {},
  ) {
    const count = await this.records.count({ where: { userId, kind: "task" } });
    if (count >= MAX_TASKS)
      throw new BadRequestException(`You can keep up to ${MAX_TASKS} tasks`);
    const timezone = String(input.timezone || defaults.timezone || "UTC");
    if (!isTimeZone(timezone))
      throw new BadRequestException("Unknown time zone");
    const title = this.text(input.title, "title", 80);
    const prompt = this.text(input.prompt, "prompt", 4000);
    const destination = await this.destination(userId, input);
    const schedule = this.schedule(input, timezone);
    // Reject unsupported dates before creating a conversation or task row.
    if (this.temporal) assertTemporalScheduleSupported(schedule, timezone);
    let conversationId =
      Number(input.conversationId ?? defaults.conversationId) || null;
    if (conversationId) {
      const owned = await this.conversations.findOne({
        where: { id: conversationId, userId },
      });
      if (!owned) conversationId = null;
    }
    // A task made on the Scheduled page gets its own chat for its answers.
    if (!conversationId && !destination.newChat)
      conversationId = await this.chatFor(userId, { title, ...destination });
    const model = currentModel(
      String(input.model || defaults.model || DEFAULT_MODEL),
    );
    const data: TaskData = {
      title,
      prompt,
      schedule,
      timezone,
      status: "active",
      conversationId,
      model: this.pricing.getModelConfig(model) ? model : DEFAULT_MODEL,
      location: this.location(input.location ?? defaults.location),
      places: this.places(input.places ?? defaults.places),
      language: defaults.language,
      nextRunAt: nextRun(schedule, timezone, new Date())?.toISOString() || null,
      runs: 0,
      ...destination,
    };
    if (!data.nextRunAt)
      throw new BadRequestException("That time has already passed");
    const row = await this.records.save(
      this.records.create({
        userId,
        kind: "task",
        recordKey: randomUUID(),
        data,
      }),
    );
    await this.temporal
      ?.upsertTaskSchedule(
        row.id,
        userId,
        data.schedule,
        data.timezone,
        data.status,
      )
      .catch((err: Error) =>
        this.logger.warn(
          `Temporal schedule create failed for task ${row.id}: ${err.message}`,
        ),
      );
    return this.serialize(row);
  }

  private updatePlan(row: WorkspaceRecord, input: Input) {
    const data = { ...(row.data as TaskData) };
    if (input.title !== undefined)
      data.title = this.text(input.title, "title", 80);
    if (input.prompt !== undefined)
      data.prompt = this.text(input.prompt, "prompt", 4000);
    if (input.model !== undefined && input.model !== data.model) {
      if (!this.pricing.getModelConfig(String(input.model)))
        throw new BadRequestException("Unknown model");
      data.model = currentModel(String(input.model));
    }
    if (input.timezone !== undefined) {
      if (!isTimeZone(String(input.timezone)))
        throw new BadRequestException("Unknown time zone");
      data.timezone = String(input.timezone);
    }
    const timing = changesTiming(input);
    if (timing)
      data.schedule = this.schedule(input, data.timezone, data.schedule);
    if (input.status !== undefined) {
      if (!["active", "paused"].includes(input.status))
        throw new BadRequestException("status must be active or paused");
      data.status = input.status;
      if (input.status === "active") data.failures = 0;
    }
    const changesSchedule = timing || input.status !== undefined;
    const pauseWithoutRewrite = !timing && input.status === "paused";
    if (this.temporal && changesSchedule && !pauseWithoutRewrite)
      assertTemporalScheduleSupported(data.schedule, data.timezone);
    // Editing the time of a finished one-off task brings it back.
    if (timing && data.status === "completed") data.status = "active";
    if (timing || input.status === "active") {
      data.nextRunAt =
        nextRun(data.schedule, data.timezone, new Date())?.toISOString() ||
        null;
      if (!data.nextRunAt && data.status === "active")
        throw new BadRequestException("That time has already passed");
    }
    return { data, changesSchedule, pauseWithoutRewrite };
  }

  private async withLockedTask<T>(
    userId: number,
    id: number,
    mutate: (
      row: WorkspaceRecord,
      records: Repository<WorkspaceRecord>,
    ) => Promise<T>,
  ): Promise<T | null> {
    // Row locks on the primary, in the same short transaction that writes the JSON.
    // Supported by both PostgreSQL and MySQL; no driver-specific JSON operators.
    return this.records.manager.transaction(
      "READ COMMITTED",
      async (manager) => {
        const records = manager.getRepository(WorkspaceRecord);
        const row = await records.findOne({
          where: { id: Number(id), userId, kind: "task" },
          lock: { mode: "pessimistic_write" },
        });
        return row ? mutate(row, records) : null;
      },
    );
  }

  async update(userId: number, id: number, input: Input) {
    const destination = await this.destination(userId, input);
    if (this.temporal && input.status === "paused" && !changesTiming(input)) {
      const initial = await this.row(userId, id);
      this.updatePlan(initial, input);
      // Keep emergency pause available without rewriting unsupported calendars.
      // This network operation must not be performed while holding a DB lock.
      await this.temporal.pauseTaskSchedule(initial.id);
    }
    const edited = await this.withLockedTask(
      userId,
      id,
      async (row, records) => {
        const plan = this.updatePlan(row, input);
        // Preserve any running lease claimed after the preliminary read.
        const moved =
          destination.projectId !== undefined &&
          destination.projectId !== (plan.data.projectId ?? null);
        Object.assign(plan.data, destination);
        if (moved) plan.data.conversationId = null;
        row.data = plan.data;
        const saved = await records.save(row);
        return { ...plan, saved };
      },
    );
    if (!edited) throw new NotFoundException("Task not found");
    const { saved, data, changesSchedule, pauseWithoutRewrite } = edited;
    if (changesSchedule && !pauseWithoutRewrite)
      await this.temporal
        ?.upsertTaskSchedule(
          saved.id,
          userId,
          data.schedule,
          data.timezone,
          data.status,
        )
        .catch((err: Error) =>
          this.logger.warn(
            `Temporal schedule update failed for task ${saved.id}: ${err.message}`,
          ),
        );
    return this.serialize(saved);
  }

  async remove(userId: number, id: number) {
    const existing = await this.row(userId, id);
    await this.records.delete({ id: existing.id, userId });
    await this.temporal?.deleteTaskSchedule(existing.id).catch(() => undefined);
    return { success: true };
  }

  async runNow(userId: number, id: number) {
    const row = await this.row(userId, id);
    const data = row.data as TaskData;
    if (data.runningSince)
      throw new BadRequestException("This task is already running");
    if (this.temporal) {
      await this.temporal.triggerTaskNow(row.id, userId);
    } else {
      afterResponse(this.run(row, false), () =>
        this.logger.warn(`Task ${row.id} could not be recorded`),
      );
    }
    return { ...this.serialize(row), running: true };
  }

  /** One run: the task's prompt goes through the chat pipeline into its chat. */
  async run(
    row: WorkspaceRecord,
    scheduled: boolean,
  ): Promise<"not-admitted" | "recorded" | "recorded-failure" | "unconfirmed"> {
    const claim = await this.withLockedTask(
      row.userId,
      row.id,
      async (fresh, records) => {
        const data = fresh.data as TaskData;
        // A delivery queued before pause can arrive after it. Admit only from
        // the fresh, locked state, never the controller's earlier snapshot.
        if (scheduled && data.status !== "active") return null;
        const started = new Date();
        if (data.runningSince != null) {
          const previous =
            typeof data.runningSince === "string"
              ? new Date(data.runningSince)
              : undefined;
          if (
            !previous ||
            !Number.isFinite(previous.getTime()) ||
            previous.toISOString() !== data.runningSince ||
            previous.getTime() > started.getTime() - STALE_RUN_MS
          )
            return null;
        }
        const lease = randomUUID();
        fresh.data = {
          ...data,
          runningSince: started.toISOString(),
          runningLease: lease,
        };
        await records.save(fresh);
        return { data: { ...data }, started, lease };
      },
    );
    if (!claim) return "not-admitted";
    const { data, started, lease } = claim;
    let error: string | null = null;
    const cost = this.pricing.getModelConfig(data.model)?.cost ?? 0;
    // The answer's opening words, so a reminder can show what it says.
    let answer = "";
    try {
      if (cost > 0 && !(await this.users.deductCredits(row.userId, cost)))
        throw new Error("Not enough credits");
      let conversationId = data.conversationId;
      const exists =
        !data.newChat &&
        conversationId &&
        (await this.conversations.findOne({
          where: { id: conversationId, userId: row.userId },
        }));
      if (!exists) conversationId = await this.chatFor(row.userId, data);
      data.conversationId = conversationId;
      // The chat pipeline streams to a response; a run streams to nowhere and
      // keeps the error event, if any, to show on the task.
      let failure: string | null = null;
      const sink = new Writable({
        write(chunk: Buffer, _encoding, done) {
          const text = chunk.toString();
          const match = /"error":"((?:[^"\\]|\\.)*)"/.exec(text);
          if (match) failure = JSON.parse(`"${match[1]}"`);
          if (answer.length < 600) answer += streamedTokens(text);
          done();
        },
      });
      // Resolved at run time: ChatService also injects this service.
      const chat = resolveChatRuntime(this.moduleRef);
      await chat.processStreamingMessage(
        row.userId,
        data.prompt,
        data.model,
        conversationId!,
        cost,
        [],
        sink as unknown as ServerResponse,
        undefined,
        undefined,
        undefined,
        {
          scheduledTask: { id: row.id, title: data.title, prompt: data.prompt },
          location: data.location || undefined,
          pinnedPlaces: data.places?.length ? data.places : undefined,
          language: data.language,
        },
      );
      error = failure;
    } catch (caught) {
      error =
        caught instanceof Error && caught.message
          ? caught.message
          : "The task failed";
      this.logger.warn(`Task ${row.id} failed: ${error}`);
    }

    let paused = false;
    const recorded = await this.withLockedTask(
      row.userId,
      row.id,
      async (fresh, records) => {
        const latest = { ...(fresh.data as TaskData) };
        // The old execution can finish after a successor reclaimed the stale row.
        // It may not reset that successor's lease or overwrite its result.
        if (
          latest.runningLease !== lease ||
          latest.runningSince !== started.toISOString()
        )
          return false;
        latest.runningSince = null;
        delete latest.runningLease;
        latest.lastRunAt = started.toISOString();
        latest.lastError = error;
        latest.runs = (latest.runs || 0) + 1;
        latest.conversationId = data.conversationId;
        latest.failures = error ? (latest.failures || 0) + 1 : 0;
        latest.history = [
          {
            at: started.toISOString(),
            finishedAt: new Date().toISOString(),
            status: error ? ("failed" as const) : ("ok" as const),
            error: error?.slice(0, 500) ?? null,
            cost: error ? 0 : cost,
            conversationId: data.conversationId,
          },
          ...(latest.history ?? []),
        ].slice(0, KEPT_RUNS);
        if (scheduled || latest.status === "active") {
          const next = nextRun(latest.schedule, latest.timezone, new Date());
          latest.nextRunAt = next?.toISOString() || null;
          if (!next && latest.status === "active") latest.status = "completed";
        }
        paused = latest.status === "active" && latest.failures >= MAX_FAILURES;
        if (paused) latest.status = "paused";
        fresh.data = latest;
        await records.save(fresh);
        return true;
      },
    );
    if (!recorded) return "unconfirmed";
    const outcome = error === null ? "recorded" : "recorded-failure";
    if (paused) {
      await this.temporal
        ?.pauseTaskSchedule(row.id)
        .catch(() =>
          this.logger.warn(`Temporal schedule of task ${row.id} still runs`),
        );
      this.tell(row, {
        category: "scheduled",
        title: `Scheduled task paused: ${data.title}`,
        message: `“${data.title}” failed ${MAX_FAILURES} times in a row and was paused. Last error: ${error}`,
        link: "/scheduled",
        action: "Review task",
      });
      return outcome;
    }
    if (data.notify === "none" || (data.notify === "errors" && !error))
      return outcome;
    const chat =
      !error && data.conversationId
        ? await this.conversations
            .findOne({
              where: { id: data.conversationId, userId: row.userId },
              select: ["id", "publicId"],
            })
            .catch(() => null)
        : null;
    this.tell(row, {
      category: "scheduled",
      title: error
        ? `Scheduled task couldn’t run: ${data.title}`
        : `Scheduled task finished: ${data.title}`,
      message: error
        ? `“${data.title}” stopped with an error: ${error}`
        : `“${data.title}” has a new result ready for you.`,
      link: chat?.publicId ? `/c/${chat.publicId}` : "/scheduled",
      action: error ? "Review task" : "Open result",
      preview: error ? undefined : answerPreview(answer),
    });
    return outcome;
  }

  private tell(row: WorkspaceRecord, input: NotifyInput) {
    if (this.notifications)
      afterResponse(this.notifications.notify(row.userId, input), () =>
        this.logger.warn(`Task ${row.id} notification failed`),
      );
  }
}
