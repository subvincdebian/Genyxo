import { planOf } from "./plan-steps.ts";
import { textFile } from "./attachments.ts";
import type { TurnFile } from "./api.ts";
import type { FileLink } from "./artifact-store.ts";
import { HELPER, type ChatStore, type Draft } from "./chat-store.ts";
import type { Chat, Message } from "./chat-state.ts";
import {
  applyEdit,
  formatResults,
  matchEol,
  changes,
  GOAL_STEPS,
  HELPER_BLOCK,
  HELPER_STEPS,
  looks,
  MAX_HELPERS,
  MAX_IDLE,
  MAX_STEPS,
  needsApproval,
  parseReply,
  PLAN_BLOCK,
  protocol,
  PROTOCOL_FILE,
  readSlice,
  RESULTS_FILE,
  TURN_HELPERS,
  type Action,
  type ActionResult,
} from "./code-agent.ts";
import { locate, named, targetOf } from "./code-folders.ts";
import { ReadLog } from "./code-output.ts";
import {
  CodeFailure,
  type CodeApi,
  type CodeProject,
  type CodeTask,
} from "./code-api.ts";
import { loadGuide } from "./folder-guide.ts";
import type { FolderNotes } from "./folder-notes.ts";
import { identity, isRow, rows, text } from "./values.ts";

export type TaskRecord = Readonly<{
  conversationId: number;
  projectId: string;
  place?: "chat";
}>;
export const isTask = (record: TaskRecord) => record.place !== "chat";
export type Step = Readonly<{
  state: "waiting" | "running" | "done" | "failed" | "rejected";
  output: string;
  undo: Readonly<{
    project: string;
    path: string;
    before: string | null;
    digest: string;
  }> | null;
}>;
export type Session = Readonly<{
  project: CodeProject | null;
  extra: readonly CodeProject[];
  place: "code" | "chat" | "agent";
  helpers: number;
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
export type Notebook = Readonly<{
  read: (folder: string) => FolderNotes;
  add: (folder: string, note: string) => boolean;
}>;
const noNotes: Notebook = {
  read: () => ({ enabled: false, own: "", notes: [] }),
  add: () => false,
};
export type Shelf = Readonly<{
  wrote: (
    conversationId: number,
    folder: string,
    file: Readonly<{ path: string; content: string; created: boolean }>,
  ) => void;
  ran: (
    conversationId: number,
    folder: string,
    since: number,
    command: string,
  ) => void;
}>;
const noShelf: Shelf = { wrote: () => {}, ran: () => {} };
export type Helper = Readonly<{
  id: string;
  parent: number;
  conversationId: number | null;
  title: string;
  state: "running" | "done" | "failed" | "stopped";
  startedAt: number;
  finishedAt: number | null;
}>;
export type Crew = Readonly<{
  load: () => string | null;
  save: (raw: string) => void;
  finished: (conversationId: number) => void;
}>;
const noCrew: Crew = { load: () => null, save: () => {}, finished: () => {} };
export type Aid = Readonly<{
  guide: (key: string, message: string, model: string) => string;
  holds: (key: string) => boolean;
}>;
const noAid: Aid = { guide: () => "", holds: () => false };
type Ending = Readonly<{
  state: "done" | "failed" | "stopped";
  report: string;
}>;
type Storage = Readonly<{
  load: () => string | null;
  save: (raw: string) => void;
}>;

const KEPT = 200;
export const NO_FOLDER = "none";
export const stepKey = (message: Message, index: number) =>
  `${message.key}:${index}`;

export class CodeStore {
  private readonly chats: ChatStore;
  private readonly api: CodeApi;
  private readonly storage: Storage;
  private readonly makeId: () => string;
  private readonly notes: Notebook;
  private readonly told = new Set<string>();
  private readonly sessions = new Map<string, Session>();
  private readonly directions = new Map<string, Direction>();
  private readonly listeners = new Set<() => void>();
  private readonly runs = new Map<string, string>();
  private readonly live = new Set<string>();
  private readonly reads = new ReadLog();
  private readonly guides = new Map<string, TurnFile>();
  private records: readonly TaskRecord[];
  private readonly shelf: Shelf;
  private readonly crew: Crew;
  private readonly aid: Aid;
  private helpers: readonly Helper[];
  private readonly reports = new Map<string, string>();
  private readonly helperOf = new Map<string, string>();
  private readonly endings = new Map<string, (ending: Ending) => void>();
  private readonly childOf = new Map<string, string>();
  queued: (key: string) => boolean = () => false;
  private readonly queue: (() => void)[] = [];
  private busy = 0;

  constructor(
    chats: ChatStore,
    api: CodeApi,
    storage: Storage,
    makeId: () => string = () => crypto.randomUUID(),
    notes: Notebook = noNotes,
    shelf: Shelf = noShelf,
    crew: Crew = noCrew,
    aid: Aid = noAid,
  ) {
    this.aid = aid;
    this.shelf = shelf;
    this.crew = crew;
    this.helpers = readHelpers(crew.load());
    this.notes = notes;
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
  readonly agents = () => this.helpers;
  readonly report = (id: string) => this.reports.get(id) ?? null;
  readonly direction = (key: string) => this.directions.get(key) ?? straight;

  direct(key: string, patch: Partial<Direction>) {
    this.directions.set(key, { ...this.direction(key), ...patch });
    this.emit();
  }

  open(
    key: string,
    project: CodeProject | null,
    extra: readonly CodeProject[] = this.sessions.get(key)?.extra ?? [],
    place: Session["place"] = this.sessions.get(key)?.place ?? "code",
  ) {
    const known = this.sessions.get(key);
    if (
      known &&
      known.project === project &&
      known.extra === extra &&
      known.place === place
    )
      return;
    this.set(key, {
      model: "auto",
      steps: {},
      count: 0,
      paused: null,
      idle: 0,
      helpers: 0,
      ...known,
      project,
      extra,
      place,
    });
    if (known && this.live.has(key)) this.advance(key);
  }

  move(key: string, project: CodeProject | null) {
    const session = this.sessions.get(key);
    const open = this.pending(key);
    this.live.delete(key);
    if (session && open && session.project?.id !== project?.id)
      this.sessions.set(key, {
        ...session,
        steps: {
          ...session.steps,
          ...Object.fromEntries(
            open.actions.flatMap((_action, index) => {
              const id = stepKey(open.message, index);
              return settled(session.steps[id]) ? [] : [[id, step("rejected")]];
            }),
          ),
        },
      });
    this.open(key, project, [], "chat");
    const chat = this.chats.get(key);
    if (chat) this.remember(chat, key);
  }

  adopt(conversationId: number, source: TaskRecord) {
    this.records = [
      { ...source, conversationId },
      ...this.records.filter((item) => item.conversationId !== conversationId),
    ].slice(0, KEPT);
    this.persist();
    this.emit();
  }

  sync() {
    this.records = readRecords(this.storage.load());
    this.emit();
  }

  forgetProject(projectId: string) {
    this.records = readRecords(
      this.storage.load() ?? JSON.stringify(this.records),
    );
    this.records = this.records.filter(
      (record) => record.projectId !== projectId,
    );
    this.persist();
    this.emit();
  }

  clear() {
    for (const run of this.runs.values())
      void this.api.cancel(run).catch(() => {});
    for (const end of this.endings.values())
      end({ state: "stopped", report: "" });
    this.endings.clear();
    this.reports.clear();
    this.helpers = [];
    this.crew.save("[]");
    this.sessions.clear();
    this.directions.clear();
    this.live.clear();
    this.guides.clear();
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
      file?: FileLink;
    }>,
  ): Promise<boolean> {
    const session = this.sessions.get(key);
    const chat = this.chats.get(key);
    if (!session || !chat || chat.active) return false;
    const { project, extra } = session;
    const aid =
      session.place === "agent"
        ? ""
        : this.aid.guide(key, input.text, input.model);
    if (!project)
      return this.chats.send(key, {
        message: input.text,
        model: input.model,
        files: aid
          ? [textFile(PROTOCOL_FILE, aid), ...input.files]
          : input.files,
        mode: input.mode,
        skillId: input.skillId,
        file: input.file,
      });
    if (this.direction(key).reached) this.direct(key, { reached: null });
    const { plan, goal } = this.direction(key);
    const parts = named(project, extra);
    const [status, entries, rules, others, tasks] = await Promise.all([
      this.api.status(project.id).catch(() => null),
      this.api.list(project.id, "").catch(() => []),
      loadGuide(this.api, project),
      Promise.all(
        parts.map(async (part) => ({
          name: part.name,
          rules: await loadGuide(this.api, part.project, 3_000),
        })),
      ),
      this.taskNews(session, key),
    ]);
    const kept = this.notes.read(project.id);
    const last = chat.messages.at(-1);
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
        folders: parts.map(({ name }) => name),
        rules: [
          rules,
          ...others.flatMap((part) =>
            part.rules ? [`Folder ${part.name}:\n${part.rules}`] : [],
          ),
        ]
          .filter(Boolean)
          .join("\n\n"),
        own: kept.own,
        memory: kept.enabled ? kept.notes.map((note) => note.text) : null,
        helper: session.place === "agent",
        offered: last?.role === "assistant" ? planOf(last.text) : [],
      }) + (aid && `\n${aid}`),
    );
    this.guides.set(key, guide);
    const open = this.pending(key);
    const results = open
      ? [
          textFile(
            RESULTS_FILE,
            formatResults(open.actions, this.resultsOf(session, open)) + tasks,
          ),
        ]
      : tasks
        ? [textFile(RESULTS_FILE, tasks.trim())]
        : [];
    this.live.add(key);
    this.set(key, {
      ...session,
      model: input.model,
      count: 0,
      idle: 0,
      helpers: 0,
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

  readonly working = (key: string): boolean =>
    Boolean(this.chats.get(key)?.active) ||
    this.aid.holds(key) ||
    (this.live.has(key) &&
      !this.sessions.get(key)?.paused &&
      this.pending(key) !== null);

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
    const child = this.helperOf.get(id);
    if (child !== undefined) {
      this.helperOf.delete(id);
      this.endings.get(child)?.({ state: "stopped", report: "" });
      if (child) {
        this.live.delete(child);
        void this.chats.stop(child);
      }
    }
    const run = this.runs.get(id);
    if (run) void this.api.cancel(run).catch(() => {});
  }

  async undo(key: string, id: string): Promise<void> {
    const session = this.sessions.get(key);
    const undo = session?.steps[id]?.undo;
    if (!session?.project || !undo) return;
    if (undo.before === null)
      await this.api.remove(undo.project, undo.path, undo.digest);
    else
      await this.api.write(undo.project, undo.path, undo.before, undo.digest);
    this.patch(key, id, { ...step("rejected"), output: "undone" });
  }

  private readonly watch = () => {
    for (const key of this.sessions.keys()) {
      const chat = this.chats.get(key);
      if (!chat) continue;
      this.remember(chat, key);
      this.trackHelper(chat);
      const last = chat.messages.at(-1);
      if (last?.status === "stopped" || last?.status === "failed")
        this.live.delete(key);
      if (!chat.active && this.live.has(key)) this.advance(key);
    }
    this.endHelpers();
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
          ? parseReply(last.text).actions.find(
              (action) => action.tool === "goal",
            )
          : undefined;
      if (verdict && this.direction(key).goal) {
        this.live.delete(key);
        if (!this.direction(key).reached)
          this.direct(key, { reached: verdict.state });
        return;
      }
      return this.push(key, session);
    }
    const { plan, goal } = this.direction(key);
    const steps = open.actions.map(
      (_action, index) => session.steps[stepKey(open.message, index)],
    );
    if (plan) {
      const blocked = open.actions.flatMap((action, index) => {
        const id = stepKey(open.message, index);
        const helper = session.place === "agent";
        return (helper ? !looks(action) : changes(action)) &&
          !settled(session.steps[id])
          ? [
              [
                id,
                {
                  ...step("rejected"),
                  output: helper ? HELPER_BLOCK : PLAN_BLOCK,
                },
              ] as const,
            ]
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
      const limit =
        session.place === "agent"
          ? HELPER_STEPS
          : goal && !plan
            ? GOAL_STEPS
            : MAX_STEPS;
      if (session.count >= limit) {
        this.set(key, { ...session, paused: "limit" });
        return;
      }
      this.set(key, { ...session, count: session.count + 1, idle: 0 });
      const results = formatResults(
        open.actions,
        this.resultsOf(session, open),
      );
      void this.taskNews(session, key).then((tasks) => {
        if (this.pending(key)?.message.key !== open.message.key) return;
        this.chats.send(key, {
          message: "Continue.",
          model: session.model,
          files: [
            ...this.reminder(key),
            textFile(RESULTS_FILE, results + tasks),
          ],
        });
      });
      return;
    }
    const next = steps.findIndex(
      (item) => !settled(item) && item?.state !== "running",
    );
    if (next < 0) return;
    const blocked = open.actions.some(
      (action, index) =>
        steps[index]?.state === "running" &&
        (action.tool !== "agent" || open.actions[next].tool !== "agent"),
    );
    if (blocked) return;
    const { mode } = targetOf(
      session.project,
      session.extra,
      open.actions[next],
    );
    if (needsApproval(open.actions[next], mode)) return;
    void this.execute(key, open.message, next);
    if (open.actions[next].tool === "agent") this.advance(key);
  }

  private async taskNews(session: Session, key?: string): Promise<string> {
    if (session.place === "agent") return "";
    const mine = new Set(
      [session.project, ...session.extra].map((project) => project?.id),
    );
    const tasks = await this.api.tasks().catch(() => []);
    const news = tasks.filter(
      (task) =>
        mine.has(task.project) &&
        this.told.has(`${task.id}:running`) &&
        task.finishedAt !== null &&
        !this.told.has(`${task.id}:finished`),
    );
    const parent = key ? this.chats.get(key)?.conversationId : null;
    for (const task of news) {
      this.told.add(`${task.id}:finished`);
      if (parent)
        this.shelf.ran(parent, task.project, task.startedAt, task.command);
    }
    return news.length
      ? `\n\n---\n\nBackground tasks that ended since the last message:\n${news.map(taskLine).join("\n")}`
      : "";
  }

  private reminder(key: string): readonly TurnFile[] {
    const guide = this.guides.get(key);
    if (!this.chats.get(key)?.context?.compacted) return [];
    this.reads.forget(key);
    return guide ? [guide] : [];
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
      last.status !== "done" ||
      this.aid.holds(key) ||
      this.queued(key)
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
        ...this.reminder(key),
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
    if (!session?.project || !action || (known && known.state !== "waiting"))
      return;
    this.patch(key, id, step("running"));
    const startedAt = Date.now();
    let next: Step;
    try {
      next =
        action.tool === "agent"
          ? await this.delegate(key, session, action, id)
          : await this.perform(key, session.project, session.extra, action, id);
    } catch (error) {
      const refused = error instanceof CodeFailure && error.code === "refused";
      next = {
        ...step(refused ? "rejected" : "failed"),
        output: reason(error instanceof CodeFailure ? error.code : "failed"),
      };
    }
    this.patch(key, id, next);
    const parent = this.chats.get(key)?.conversationId;
    if (parent && action.tool === "run" && !action.background)
      this.shelf.ran(
        parent,
        targetOf(session.project, session.extra, action).id,
        startedAt,
        action.command,
      );
    if (
      parent &&
      next.undo &&
      (action.tool === "write" || action.tool === "edit")
    )
      this.shelf.wrote(parent, next.undo.project, {
        path: next.undo.path,
        content:
          action.tool === "write"
            ? action.content
            : await this.api
                .read(next.undo.project, next.undo.path)
                .then(({ content }) => content)
                .catch(() => ""),
        created: next.undo.before === null,
      });
    if (this.live.has(key)) this.advance(key);
  }

  private async delegate(
    key: string,
    session: Session,
    action: Extract<Action, { tool: "agent" }>,
    id: string,
  ): Promise<Step> {
    const parent = this.chats.get(key)?.conversationId;
    const used = this.sessions.get(key)?.helpers ?? 0;
    if (!session.project || !parent || used >= TURN_HELPERS)
      return {
        ...step("failed"),
        output: `no more helper agents in this turn, the limit is ${TURN_HELPERS}`,
      };
    this.set(key, {
      ...(this.sessions.get(key) ?? session),
      helpers: used + 1,
    });
    const helper: Helper = {
      id: this.makeId(),
      parent,
      conversationId: null,
      title: action.title,
      state: "running",
      startedAt: Date.now(),
      finishedAt: null,
    };
    this.saveHelpers([helper, ...this.helpers]);
    this.helperOf.set(id, "");
    if (this.busy >= MAX_HELPERS)
      await new Promise<void>((free) => this.queue.push(free));
    else this.busy += 1;
    let ending: Ending = { state: "stopped", report: "" };
    let conversationId: number | null = null;
    try {
      if (this.helperOf.has(id)) {
        const child = this.chats.create(null, HELPER);
        this.helperOf.set(id, child);
        this.childOf.set(child, helper.id);
        this.open(child, session.project, session.extra, "agent");
        this.direct(child, { plan: true });
        const sent = await this.send(child, {
          text: action.task,
          files: [],
          model: session.model,
        });
        ending = !this.helperOf.has(id)
          ? ending
          : sent
            ? await new Promise<Ending>((resolve) => {
                this.endings.set(child, resolve);
                this.endHelpers();
              })
            : { state: "failed", report: "" };
        this.endings.delete(child);
        conversationId = this.chats.get(child)?.conversationId ?? null;
        this.live.delete(child);
        if (!this.helperOf.has(id)) void this.chats.stop(child);
      }
    } finally {
      const free = this.queue.shift();
      if (free) free();
      else this.busy -= 1;
      this.helperOf.delete(id);
    }
    if (ending.report) this.reports.set(helper.id, ending.report);
    this.changeHelper(helper.id, {
      state: ending.state,
      finishedAt: Date.now(),
      ...(conversationId ? { conversationId } : {}),
    });
    if (conversationId) this.crew.finished(conversationId);
    return ending.state === "done"
      ? { ...step("done"), output: ending.report }
      : {
          ...step(ending.state === "stopped" ? "rejected" : "failed"),
          output:
            ending.state === "stopped"
              ? "the user stopped the helper agent"
              : "the helper agent did not finish",
        };
  }

  private trackHelper(chat: Chat) {
    const id = this.childOf.get(chat.key);
    if (!id || !chat.conversationId) return;
    const known = this.helpers.find((item) => item.id === id);
    if (known && known.conversationId === null)
      this.changeHelper(id, { conversationId: chat.conversationId });
  }

  private endHelpers() {
    for (const [child, end] of this.endings) {
      const chat = this.chats.get(child);
      if (chat?.active) continue;
      const last = chat?.messages.at(-1);
      if (last?.role !== "assistant" || last.status === "failed") {
        end({ state: "failed", report: "" });
        continue;
      }
      if (last.status === "stopped") {
        end({ state: "stopped", report: "" });
        continue;
      }
      if (this.pending(child) && !this.sessions.get(child)?.paused) continue;
      const report = parseReply(last.text).prose;
      end({ state: report ? "done" : "failed", report });
    }
  }

  private changeHelper(id: string, patch: Partial<Helper>) {
    this.saveHelpers(
      this.helpers.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    );
  }

  private saveHelpers(helpers: readonly Helper[]) {
    const mine = new Set(helpers.map((item) => item.id));
    this.helpers = [
      ...helpers,
      ...readHelpers(this.crew.load()).filter((item) => !mine.has(item.id)),
    ].slice(0, KEPT);
    this.crew.save(JSON.stringify(this.helpers));
    this.emit();
  }

  private async perform(
    key: string,
    main: CodeProject,
    extra: readonly CodeProject[],
    action: Action,
    id: string,
  ): Promise<Step> {
    const project = targetOf(main, extra, action).id;
    const path = "path" in action ? locate(main, extra, action.path).path : "";
    switch (action.tool) {
      case "goal":
      case "agent":
        return step("done");
      case "invalid":
        return { ...step("failed"), output: action.reason };
      case "list": {
        const entries = await this.api.list(project, path);
        return {
          ...step("done"),
          output:
            entries
              .map((entry) => (entry.directory ? `${entry.name}/` : entry.name))
              .join("\n") || "(empty)",
        };
      }
      case "read": {
        const { content } = await this.api.read(project, path);
        return {
          ...step("done"),
          output: this.reads.fresh(
            key,
            `${project}:${path}:${action.from}`,
            readSlice(content, action.from),
            this.chats.get(key)?.messages.length ?? 0,
          ),
        };
      }
      case "search": {
        const found = [
          ...(await this.api.search(main.id, action.query)),
          ...(
            await Promise.all(
              named(main, extra).map(async ({ name, project: other }) =>
                (await this.api.search(other.id, action.query)).map(
                  (match) => ({
                    ...match,
                    path: `${name}:${match.path}`,
                  }),
                ),
              ),
            )
          ).flat(),
        ];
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
          .read(project, path)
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
          path,
          change.content,
          before?.digest ?? null,
        );
        return {
          ...step("done"),
          output: "the file is saved",
          undo: {
            project,
            path,
            before: before?.content ?? null,
            digest,
          },
        };
      }
      case "remember":
        return this.notes.read(main.id).enabled &&
          this.notes.add(main.id, action.note)
          ? { ...step("done"), output: "saved" }
          : {
              ...step("failed"),
              output: "the memory of this folder is off or full",
            };
      case "task": {
        const mine = new Set([main, ...extra].map(({ id: other }) => other));
        const find = async () =>
          (await this.api.tasks()).find(
            (task) => task.id === action.id && mine.has(task.project),
          );
        const found = await find();
        if (!found)
          return { ...step("failed"), output: "there is no such task" };
        if (action.stop && found.finishedAt === null)
          await this.api.taskStop(found.project, found.id);
        const output = await this.api.taskOutput(found.project, found.id);
        const now = action.stop ? { ...found, stopped: true } : found;
        if (now.finishedAt !== null) this.told.add(`${now.id}:finished`);
        return { ...step("done"), output: `${taskLine(now)}\n${output}` };
      }
      case "run": {
        if (action.background) {
          const task = await this.api.taskStart(
            project,
            action.command,
            action.title ?? "",
          );
          this.told.add(`${task.id}:running`);
          return {
            ...step("done"),
            output: `background task ${task.id} is running. Look at it with {"tool": "task", "id": ${task.id}}. Its end is reported to you in a later message.`,
          };
        }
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
    if (!conversationId || !session || session.place === "agent") return;
    const known = this.records.find(
      (item) => item.conversationId === conversationId,
    );
    const projectId = session.project?.id ?? NO_FOLDER;
    const chatting = session.place === "chat";
    if (known && (!chatting || isTask(known) || known.projectId === projectId))
      return;
    if (!known && chatting && !session.project) return;
    const saved = readRecords(this.storage.load());
    this.records = [
      ...(chatting && !session.project
        ? []
        : [
            {
              conversationId,
              projectId,
              ...(chatting ? { place: "chat" as const } : {}),
            },
          ]),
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
    this.endHelpers();
  }

  private persist() {
    this.storage.save(JSON.stringify(this.records));
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

const step = (state: Step["state"]): Step => ({
  state,
  output: "",
  undo: null,
});
const settled = (item: Step | undefined) =>
  item !== undefined && item.state !== "waiting" && item.state !== "running";

const taskLine = (task: CodeTask) =>
  `task ${task.id}: ${task.command}\nstate: ${
    task.stopped
      ? "stopped"
      : task.finishedAt === null
        ? "running"
        : `finished, exit code ${task.exitCode ?? "unknown"}`
  }`;

const reason = (code: string) =>
  ({
    denied: "access to this path is not allowed",
    missing: "the path does not exist",
    binary: "the file is not text",
    large: "the file is too large",
    changed: "the file changed on disk, read it again",
    untrusted: "the user has not trusted this folder",
    refused: "the user did not allow commands in this folder",
    elevated: "commands are off while the app runs as administrator",
    invalid: "the request is not valid",
    tasks: "too many background tasks are running, stop one first",
  })[code] ?? "the action failed";

function readHelpers(raw: string | null): readonly Helper[] {
  try {
    return rows(JSON.parse(raw ?? "[]"), (row) => {
      const id = text(row.id);
      const parent = identity(row.parent);
      const startedAt = Number(row.startedAt) || 0;
      if (!id || !parent) return null;
      const state =
        row.state === "done" || row.state === "failed" ? row.state : "stopped";
      return {
        id,
        parent,
        conversationId: identity(row.conversationId),
        title: text(row.title),
        state,
        startedAt,
        finishedAt: Number(row.finishedAt) || startedAt,
      };
    });
  } catch {
    return [];
  }
}

function readRecords(raw: string | null): readonly TaskRecord[] {
  try {
    return rows(JSON.parse(raw ?? "[]"), (row) => {
      const conversationId = isRow(row) ? identity(row.conversationId) : null;
      const projectId = text(row.projectId);
      return conversationId && projectId
        ? {
            conversationId,
            projectId,
            ...(row.place === "chat" ? { place: "chat" as const } : {}),
          }
        : null;
    });
  } catch {
    return [];
  }
}
