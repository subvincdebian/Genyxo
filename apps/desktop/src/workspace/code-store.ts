import { textFile } from "./attachments.ts";
import type { TurnFile } from "./api.ts";
import type { ChatStore, Draft } from "./chat-store.ts";
import type { Chat, Message } from "./chat-state.ts";
import {
  applyEdit,
  formatResults,
  matchEol,
  changes,
  GOAL_STEPS,
  MAX_IDLE,
  MAX_STEPS,
  needsApproval,
  parseReply,
  PLAN_BLOCK,
  protocol,
  PROTOCOL_FILE,
  readSlice,
  RESULTS_FILE,
  type Action,
  type ActionResult,
} from "./code-agent.ts";
import { CodeFailure, type CodeApi, type CodeProject } from "./code-api.ts";
import { identity, isRow, rows, text } from "./values.ts";

export type TaskRecord = Readonly<{
  conversationId: number;
  projectId: string;
}>;
export type Step = Readonly<{
  state: "waiting" | "running" | "done" | "failed" | "rejected";
  output: string;
  undo: Readonly<{
    path: string;
    before: string | null;
    digest: string;
  }> | null;
}>;
export type Session = Readonly<{
  project: CodeProject | null;
  model: string;
  steps: Readonly<Record<string, Step>>;
  count: number;
  paused: "limit" | "rejected" | null;
  idle: number;
}>;
export type Direction = Readonly<{
  plan: boolean;
  goal: string | null;
  reached: "done" | "blocked" | null;
}>;
const straight: Direction = { plan: false, goal: null, reached: null };
type Storage = Readonly<{ load: () => string | null; save: (raw: string) => void }>;

const KEPT = 60;
export const NO_FOLDER = "none";
export const stepKey = (message: Message, index: number) =>
  `${message.key}:${index}`;

export class CodeStore {
  private readonly chats: ChatStore;
  private readonly api: CodeApi;
  private readonly storage: Storage;
  private readonly makeId: () => string;
  private readonly sessions = new Map<string, Session>();
  private readonly directions = new Map<string, Direction>();
  private readonly listeners = new Set<() => void>();
  private readonly runs = new Map<string, string>();
  private readonly live = new Set<string>();
  private records: readonly TaskRecord[];

  constructor(
    chats: ChatStore,
    api: CodeApi,
    storage: Storage,
    makeId: () => string = () => crypto.randomUUID(),
  ) {
    this.chats = chats;
    this.api = api;
    this.storage = storage;
    this.makeId = makeId;
    this.records = readRecords(storage.load());
    chats.subscribe(this.watch);
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly get = (key: string) => this.sessions.get(key);
  readonly tasks = () => this.records;
  readonly direction = (key: string) => this.directions.get(key) ?? straight;

  direct(key: string, patch: Partial<Direction>) {
    this.directions.set(key, { ...this.direction(key), ...patch });
    this.emit();
  }

  open(key: string, project: CodeProject | null) {
    const known = this.sessions.get(key);
    if (known && known.project === project) return;
    this.set(key, {
      model: "auto",
      steps: {},
      count: 0,
      paused: null,
      idle: 0,
      ...known,
      project,
    });
    if (known && this.live.has(key)) this.advance(key);
  }

  sync() {
    this.records = readRecords(this.storage.load());
    this.emit();
  }

  forgetProject(projectId: string) {
    this.records = readRecords(this.storage.load() ?? JSON.stringify(this.records));
    this.records = this.records.filter(
      (record) => record.projectId !== projectId,
    );
    this.persist();
    this.emit();
  }

  clear() {
    for (const run of this.runs.values())
      void this.api.cancel(run).catch(() => {});
    this.sessions.clear();
    this.directions.clear();
    this.live.clear();
    this.records = [];
    this.persist();
    this.emit();
  }

  async send(
    key: string,
    input: Readonly<{
      text: string;
      files: readonly TurnFile[];
      model: string;
      skillId?: number;
      mode?: Draft["mode"];
    }>,
  ): Promise<boolean> {
    const session = this.sessions.get(key);
    const chat = this.chats.get(key);
    if (!session || !chat || chat.active) return false;
    const { project } = session;
    if (!project)
      return this.chats.send(key, {
        message: input.text,
        model: input.model,
        files: input.files,
        mode: input.mode,
        skillId: input.skillId,
      });
    if (this.direction(key).reached) this.direct(key, { reached: null });
    const { plan, goal } = this.direction(key);
    const [status, entries] = await Promise.all([
      this.api.status(project.id).catch(() => null),
      this.api.list(project.id, "").catch(() => []),
    ]);
    const guide = textFile(
      PROTOCOL_FILE,
      protocol({
        name: project.name,
        branch: status?.branch ?? null,
        entries: entries
          .slice(0, 80)
          .map((entry) => (entry.directory ? `${entry.name}/` : entry.name)),
        task: input.text,
        mode: project.mode,
        remote: project.host,
        plan,
        goal: plan ? null : goal,
      }),
    );
    const open = this.pending(key);
    const results = open
      ? [
          textFile(
            RESULTS_FILE,
            formatResults(open.actions, this.resultsOf(session, open)),
          ),
        ]
      : [];
    this.live.add(key);
    this.set(key, {
      ...session,
      model: input.model,
      count: 0,
      idle: 0,
      paused: null,
      steps: open
        ? {
            ...session.steps,
            ...Object.fromEntries(
              open.actions.flatMap((_action, index) => {
                const id = stepKey(open.message, index);
                return settled(session.steps[id])
                  ? []
                  : [[id, step("rejected")]];
              }),
            ),
          }
        : session.steps,
    });
    return this.chats.send(key, {
      message: input.text,
      model: input.model,
      files: [guide, ...results, ...input.files],
      skillId: input.skillId,
    });
  }

  pending(key: string): Readonly<{
    message: Message;
    actions: readonly Action[];
  }> | null {
    const chat = this.chats.get(key);
    const message = chat?.messages.at(-1);
    if (
      !chat ||
      chat.active ||
      message?.role !== "assistant" ||
      message.status !== "done"
    )
      return null;
    const { actions } = parseReply(message.text);
    const finished =
      actions.every((action) => action.tool === "goal") ||
      (this.direction(key).reached !== null &&
        actions.some((action) => action.tool === "goal"));
    return actions.length && !finished ? { message, actions } : null;
  }

  approve(key: string, index: number) {
    this.live.add(key);
    const open = this.pending(key);
    if (open?.actions[index]) void this.execute(key, open.message, index);
  }

  reject(key: string, index: number) {
    const open = this.pending(key);
    const session = this.sessions.get(key);
    if (!open || !session) return;
    this.set(key, {
      ...session,
      paused: "rejected",
      steps: {
        ...session.steps,
        [stepKey(open.message, index)]: step("rejected"),
      },
    });
  }

  resume(key: string) {
    const session = this.sessions.get(key);
    if (!session) return;
    this.live.add(key);
    this.set(key, { ...session, paused: null, count: 0, idle: 0 });
    this.advance(key);
  }

  cancel(id: string) {
    const run = this.runs.get(id);
    if (run) void this.api.cancel(run).catch(() => {});
  }

  async undo(key: string, id: string): Promise<void> {
    const session = this.sessions.get(key);
    const undo = session?.steps[id]?.undo;
    if (!session?.project || !undo) return;
    if (undo.before === null)
      await this.api.remove(session.project.id, undo.path, undo.digest);
    else
      await this.api.write(
        session.project.id,
        undo.path,
        undo.before,
        undo.digest,
      );
    this.patch(key, id, { ...step("rejected"), output: "undone" });
  }

  private readonly watch = () => {
    for (const key of this.sessions.keys()) {
      const chat = this.chats.get(key);
      if (!chat) continue;
      this.remember(chat, key);
      const last = chat.messages.at(-1);
      if (last?.status === "stopped" || last?.status === "failed")
        this.live.delete(key);
      if (!chat.active && this.live.has(key)) this.advance(key);
    }
  };

  private advance(key: string): void {
    const open = this.pending(key);
    const session = this.sessions.get(key);
    if (!session?.project || session.paused) return;
    if (!open) {
      const chat = this.chats.get(key);
      const last = chat?.messages.at(-1);
      const verdict =
        last?.role === "assistant" && last.status === "done" && !chat?.active
          ? parseReply(last.text).actions.find((action) => action.tool === "goal")
          : undefined;
      if (verdict && this.direction(key).goal) {
        this.live.delete(key);
        if (!this.direction(key).reached)
          this.direct(key, { reached: verdict.state });
        return;
      }
      return this.push(key, session);
    }
    const { mode } = session.project;
    const { plan, goal } = this.direction(key);
    const steps = open.actions.map(
      (_action, index) => session.steps[stepKey(open.message, index)],
    );
    if (plan) {
      const blocked = open.actions.flatMap((action, index) => {
        const id = stepKey(open.message, index);
        return changes(action) && !settled(session.steps[id])
          ? [[id, { ...step("rejected"), output: PLAN_BLOCK }] as const]
          : [];
      });
      if (blocked.length) {
        this.set(key, {
          ...session,
          steps: { ...session.steps, ...Object.fromEntries(blocked) },
        });
        return this.advance(key);
      }
    }
    if (steps.every(settled)) {
      const verdict = open.actions.find((action) => action.tool === "goal");
      if (verdict && goal) {
        this.live.delete(key);
        this.direct(key, { reached: verdict.state });
        return;
      }
      if (session.count >= (goal && !plan ? GOAL_STEPS : MAX_STEPS)) {
        this.set(key, { ...session, paused: "limit" });
        return;
      }
      this.set(key, { ...session, count: session.count + 1, idle: 0 });
      this.chats.send(key, {
        message: "Continue.",
        model: session.model,
        files: [
          textFile(
            RESULTS_FILE,
            formatResults(open.actions, this.resultsOf(session, open)),
          ),
        ],
      });
      return;
    }
    if (steps.some((item) => item?.state === "running")) return;
    const next = steps.findIndex((item) => !settled(item));
    if (!needsApproval(open.actions[next], mode))
      void this.execute(key, open.message, next);
  }

  private push(key: string, session: Session) {
    const { plan, goal, reached } = this.direction(key);
    const chat = this.chats.get(key);
    const last = chat?.messages.at(-1);
    if (
      !goal ||
      plan ||
      reached ||
      !chat ||
      chat.active ||
      last?.role !== "assistant" ||
      last.status !== "done"
    )
      return;
    if (session.idle >= MAX_IDLE || session.count >= GOAL_STEPS) {
      this.set(key, { ...session, paused: "limit" });
      return;
    }
    this.set(key, {
      ...session,
      count: session.count + 1,
      idle: session.idle + 1,
    });
    this.chats.send(key, {
      message: "Continue.",
      model: session.model,
      files: [
        textFile(
          RESULTS_FILE,
          `Your last reply had no action blocks, so nothing ran.\nGoal: ${goal}\nContinue with the next step, or send one goal action with the state done or blocked.`,
        ),
      ],
    });
  }

  private async execute(key: string, message: Message, index: number) {
    const session = this.sessions.get(key);
    const action = parseReply(message.text).actions[index];
    const id = stepKey(message, index);
    const known = session?.steps[id];
    if (!session?.project || !action || (known && known.state !== "waiting")) return;
    this.patch(key, id, step("running"));
    let next: Step;
    try {
      next = await this.perform(session.project.id, action, id);
    } catch (error) {
      next = {
        ...step("failed"),
        output: reason(error instanceof CodeFailure ? error.code : "failed"),
      };
    }
    this.patch(key, id, next);
    if (this.live.has(key)) this.advance(key);
  }

  private async perform(
    project: string,
    action: Action,
    id: string,
  ): Promise<Step> {
    switch (action.tool) {
      case "goal":
        return step("done");
      case "invalid":
        return { ...step("failed"), output: action.reason };
      case "list": {
        const entries = await this.api.list(project, action.path);
        return {
          ...step("done"),
          output:
            entries
              .map((entry) => (entry.directory ? `${entry.name}/` : entry.name))
              .join("\n") || "(empty)",
        };
      }
      case "read": {
        const { content } = await this.api.read(project, action.path);
        return { ...step("done"), output: readSlice(content, action.from) };
      }
      case "search": {
        const found = await this.api.search(project, action.query);
        return {
          ...step("done"),
          output:
            found
              .map((match) =>
                match.line
                  ? `${match.path}:${match.line}: ${match.text}`
                  : match.path,
              )
              .join("\n") || "no matches",
        };
      }
      case "edit":
      case "write": {
        const before = await this.api
          .read(project, action.path)
          .catch((error: unknown) => {
            if (
              action.tool === "write" &&
              error instanceof CodeFailure &&
              error.code === "missing"
            )
              return null;
            throw error;
          });
        const change =
          action.tool === "edit"
            ? applyEdit(before?.content ?? "", action.search, action.replace)
            : {
                content: before
                  ? matchEol(before.content, action.content)
                  : action.content,
              };
        if ("error" in change)
          return { ...step("failed"), output: change.error };
        const digest = await this.api.write(
          project,
          action.path,
          change.content,
          before?.digest ?? null,
        );
        return {
          ...step("done"),
          output: "the file is saved",
          undo: { path: action.path, before: before?.content ?? null, digest },
        };
      }
      case "run": {
        const run = this.makeId();
        this.runs.set(id, run);
        try {
          const result = await this.api.run(project, run, action.command);
          const note = result.timedOut
            ? "stopped after 10 minutes"
            : `exit code: ${result.exitCode ?? "stopped by the user"}`;
          return {
            ...step(result.exitCode === 0 ? "done" : "failed"),
            output: `${note}${result.truncated ? "\n[earlier output dropped]" : ""}\n${result.output}`,
          };
        } finally {
          this.runs.delete(id);
        }
      }
    }
  }

  private resultsOf(
    session: Session,
    open: Readonly<{ message: Message; actions: readonly Action[] }>,
  ): readonly (ActionResult | undefined)[] {
    return open.actions.map((_action, index) => {
      const item = session.steps[stepKey(open.message, index)];
      return item && settled(item)
        ? {
            status: item.state as ActionResult["status"],
            output: item.output,
          }
        : undefined;
    });
  }

  private remember(chat: Chat, key: string) {
    const { conversationId } = chat;
    const session = this.sessions.get(key);
    if (!conversationId || !session) return;
    if (this.records.some((item) => item.conversationId === conversationId))
      return;
    const saved = readRecords(this.storage.load());
    this.records = [
      { conversationId, projectId: session.project?.id ?? NO_FOLDER },
      ...(saved.length ? saved : this.records).filter(
        (item) => item.conversationId !== conversationId,
      ),
    ].slice(0, KEPT);
    this.persist();
    this.emit();
  }

  private patch(key: string, id: string, next: Step) {
    const session = this.sessions.get(key);
    if (session)
      this.set(key, { ...session, steps: { ...session.steps, [id]: next } });
  }

  private set(key: string, session: Session) {
    this.sessions.set(key, session);
    this.emit();
  }

  private persist() {
    this.storage.save(JSON.stringify(this.records));
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

const step = (state: Step["state"]): Step => ({ state, output: "", undo: null });
const settled = (item: Step | undefined) =>
  item !== undefined && item.state !== "waiting" && item.state !== "running";

const reason = (code: string) =>
  ({
    denied: "access to this path is not allowed",
    missing: "the path does not exist",
    binary: "the file is not text",
    large: "the file is too large",
    changed: "the file changed on disk, read it again",
    untrusted: "the user has not trusted this folder",
    elevated: "commands are off while the app runs as administrator",
    invalid: "the request is not valid",
  })[code] ?? "the action failed";

function readRecords(raw: string | null): readonly TaskRecord[] {
  try {
    return rows(JSON.parse(raw ?? "[]"), (row) => {
      const conversationId = isRow(row) ? identity(row.conversationId) : null;
      const projectId = text(row.projectId);
      return conversationId && projectId ? { conversationId, projectId } : null;
    });
  } catch {
    return [];
  }
}
