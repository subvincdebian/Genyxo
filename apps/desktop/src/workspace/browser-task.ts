import type { TurnFile } from "./api.ts";
import { encode, textFile } from "./attachments.ts";
import {
  asksForBrowser,
  BROWSER_ROUNDS,
  browserGuide,
  suitsChrome,
  wantsBrowser,
  wantsChrome,
  wantsMine,
  type BrowserPlace,
  describePage,
  readBrowserSteps,
  reportSteps,
  toResult,
  type BrowserStep,
  type OpenTab,
  type StepResult,
} from "./browser-agent.ts";
import type { BrowserApi, PageView, Wish } from "./browser-api.ts";
import { hostOf } from "./browser-address.ts";
import type { BrowserStore } from "./browser-store.ts";
import type { Message } from "./chat-state.ts";
import type { ChatStore } from "./chat-store.ts";
import { parseReply, PROTOCOL_FILE, RESULTS_FILE } from "./code-agent.ts";
import type { Shown } from "../page/overlay.ts";

export type AgentPhase = "thinking" | "acting" | "asking" | "hands";
export type HandsReason =
  "taken" | "limit" | "private" | "file" | "closed" | "asked" | "failed";
export type BrowserTask = Readonly<{
  phase: AgentPhase;
  tab: string | null;
  note: string;
  ask: string;
  site: string;
  hands: HandsReason | null;
}>;
export type StepMark = Readonly<{
  state: "running" | "done" | "failed" | "declined" | "person";
  note: string;
}>;
export type BrowserWords = Readonly<{
  working: string;
  deciding: string;
  yours: string;
  done: string;
  thinking: string;
  stop: string;
  take: string;
  go: string;
}>;
type Run = {
  id: number;
  model: string;
  rounds: number;
  handled: string;
  tab: string | null;
  desk: Desk;
};
type Port = Readonly<{
  open: () => string | Promise<string>;
  show: (tab: string, chat: string) => void;
  close: (tab: string) => void;
  ids?: (chat: string) => readonly string[];
  front?: (chat: string) => string | null;
}>;

type Desk = Readonly<{ store: BrowserStore; port: Port }>;
type Gate = Readonly<{
  free: (site: string) => boolean;
  always: (site: string) => void;
}>;

const REMIND = 10;
const acting: readonly BrowserStep["tool"][] = [
  "open",
  "click",
  "type",
  "select",
  "press",
];
const quiet = () => {};
export const inChrome = (tab: string) => tab.startsWith("chrome:");
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
export const browserStepKey = (message: Message, index: number) =>
  `${message.key}:${index}`;

export class BrowserAgent {
  words: BrowserWords | null = null;
  calm: () => boolean = () => false;
  private readonly chats: ChatStore;
  private readonly api: BrowserApi;
  private readonly home: Desk;
  private readonly chrome: (Desk & Readonly<{ ready: () => boolean }>) | null;
  private readonly place: BrowserPlace;
  private readonly gate: Gate | null;
  private readonly passed = new Map<string, Set<string>>();
  private readonly wait: (ms: number) => Promise<void>;
  private readonly tasks = new Map<string, BrowserTask>();
  private readonly runs = new Map<string, Run>();
  private readonly answers = new Map<string, (yes: boolean) => void>();
  private readonly returns = new Map<string, () => void>();
  private readonly ears = new Set<string>();
  private readonly shown = new Map<string, Shown>();
  private readonly used = new Map<string, Desk>();
  private readonly listeners = new Set<() => void>();
  private marks: Readonly<Record<string, StepMark>> = {};
  private serial = 0;

  constructor(input: {
    chats: ChatStore;
    api: BrowserApi;
    store: BrowserStore;
    port: Port;
    chrome?: Desk & Readonly<{ ready: () => boolean }>;
    place?: BrowserPlace;
    gate?: Gate;
    wait?: (ms: number) => Promise<void>;
  }) {
    this.chats = input.chats;
    this.api = input.api;
    this.home = { store: input.store, port: input.port };
    this.chrome = input.chrome ?? null;
    this.place = input.place ?? "inside";
    this.gate = input.gate ?? null;
    this.wait = input.wait ?? pause;
    this.chats.subscribe(this.watch);
    for (const { store } of this.desks())
      store.watch((event) => {
        if (event.kind === "left") this.leave(event.tab);
        if (event.kind === "opened")
          for (const [key, run] of this.runs)
            if (run.tab === event.tab && this.tasks.has(key))
              this.point(key, run, event.opened);
        if (event.kind === "page" && !event.page.loading) {
          const last = this.shown.get(event.tab);
          if (last) void this.api.show(event.tab, last).catch(quiet);
        }
      });
  }

  private readonly desks = (): readonly Desk[] =>
    this.chrome ? [this.home, this.chrome] : [this.home];
  private readonly deskOf = (tab: string): Desk =>
    this.chrome && inChrome(tab) ? this.chrome : this.home;
  private readonly pageOf = (tab: string) => this.deskOf(tab).store.get(tab);

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly get = (key: string) => this.tasks.get(key);
  readonly steps = () => this.marks;

  readonly guide = (key: string, message: string, model: string): string => {
    this.halt(key);
    const chrome = this.chrome !== null && wantsChrome(message);
    const wanted = chrome || wantsMine(message) || wantsBrowser(message);
    const desk =
      this.chrome?.ready() && (chrome || suitsChrome(message))
        ? this.chrome
        : wanted
          ? this.home
          : (this.used.get(key) ?? this.home);
    const tabs = this.tabs(desk, key);
    if (
      !this.used.has(key) &&
      !chrome &&
      !tabs.some(({ url }) => url) &&
      !asksForBrowser(message)
    ) {
      this.runs.delete(key);
      return "";
    }
    this.serial += 1;
    const front = desk.port.front?.(key) ?? desk.store.front();
    const before = this.runs.get(key)?.tab;
    this.runs.set(key, {
      id: this.serial,
      model,
      desk,
      rounds: 0,
      handled: this.chats.get(key)?.messages.at(-1)?.key ?? "",
      tab:
        [front, before].find(
          (tab) =>
            typeof tab === "string" &&
            tabs.some(({ id }) => id === tab) &&
            !this.taken(tab, key),
        ) ?? null,
    });
    return browserGuide(
      tabs,
      wanted,
      chrome && desk !== this.chrome ? "missing" : this.placeOf(desk),
    );
  };

  readonly holds = (key: string): boolean => {
    const last = this.chats.get(key)?.messages.at(-1);
    return (
      this.tasks.has(key) ||
      (this.runs.has(key) &&
        last?.role === "assistant" &&
        last.status === "done" &&
        this.stepsOf(last).length > 0)
    );
  };
  readonly asks = (key: string) => {
    const phase = this.tasks.get(key)?.phase;
    return phase === "asking" || phase === "hands";
  };

  reply(key: string, yes: boolean) {
    this.answers.get(key)?.(yes);
  }

  always(key: string) {
    const site = this.tasks.get(key)?.site;
    if (site) this.gate?.always(site);
    this.reply(key, true);
  }

  resume(key: string) {
    this.returns.get(key)?.();
  }

  take(key: string) {
    const task = this.tasks.get(key);
    const run = this.runs.get(key);
    if (!task || !run || task.phase === "hands") return;
    const thinking = Boolean(this.chats.get(key)?.active);
    if (thinking) void this.chats.stop(key);
    this.answers.get(key)?.(false);
    this.serial += 1;
    run.id = this.serial;
    void this.give(key, run, "taken").then((back) => {
      if (back)
        void this.go(
          key,
          run,
          "The user took control for a while and gave it back. Look at the page and go on.",
        );
    });
  }

  stop(key: string) {
    if (this.chats.get(key)?.active) void this.chats.stop(key);
    this.halt(key);
    this.runs.delete(key);
  }

  leave(tab: string) {
    this.shown.delete(tab);
    for (const [key, run] of this.runs) {
      if (run.tab !== tab) continue;
      if (this.tasks.has(key)) this.stop(key);
      else run.tab = null;
    }
  }

  clear() {
    for (const key of this.tasks.keys()) this.halt(key);
    this.runs.clear();
    this.used.clear();
    this.passed.clear();
    this.marks = {};
    this.emit();
  }

  private halt(key: string) {
    const run = this.runs.get(key);
    if (run) {
      this.serial += 1;
      run.id = this.serial;
    }
    this.answers.get(key)?.(false);
    this.answers.delete(key);
    this.returns.delete(key);
    if (this.tasks.has(key)) this.end(key, "off");
  }

  private taken(tab: string, key: string) {
    return [...this.runs].some(
      ([other, run]) =>
        other !== key && run.tab === tab && this.tasks.has(other),
    );
  }

  private readonly stepsOf = (message: Message) =>
    parseReply(message.text).actions.length
      ? []
      : readBrowserSteps(message.text);

  private readonly watch = () => {
    for (const [key, run] of this.runs) {
      const chat = this.chats.get(key);
      const last = chat?.messages.at(-1);
      if (!chat) {
        this.halt(key);
        this.runs.delete(key);
        continue;
      }
      if (
        chat.active ||
        last?.role !== "assistant" ||
        last.key === run.handled ||
        this.tasks.get(key)?.phase === "hands"
      )
        continue;
      run.handled = last.key;
      const steps = last.status === "done" ? this.stepsOf(last) : [];
      if (steps.length) void this.perform(key, run, last, steps);
      else if (this.tasks.has(key))
        this.end(key, last.status === "done" ? "done" : "off");
    }
  };

  private async perform(
    key: string,
    run: Run,
    message: Message,
    steps: readonly BrowserStep[],
  ) {
    const turn = run.id;
    const gone = () => run.id !== turn || this.runs.get(key) !== run;
    this.used.set(key, run.desk);
    const results: StepResult[] = [];
    let page = 1;
    let picture = false;
    this.set(key, run, { phase: "acting", note: steps[0].note });
    for (const [index, step] of steps.entries()) {
      const id = browserStepKey(message, index);
      this.mark(id, { state: "running", note: "" });
      let result: StepResult;
      if (step.tool === "look") {
        page = Number(step.act.page) || 1;
        picture ||= step.act.picture === true;
        result = { state: "done", note: "" };
      } else
        result = await this.step(key, run, step, gone).catch(
          (error: unknown): StepResult => ({
            state: "failed",
            note:
              error === "slow"
                ? "the page did not answer in time"
                : "the action failed",
          }),
        );
      if (gone()) {
        this.mark(id, { state: "declined", note: "" });
        return;
      }
      this.mark(id, result);
      results.push(result);
      if (result.state !== "done") break;
    }
    run.rounds += 1;
    if (run.rounds >= BROWSER_ROUNDS) {
      run.rounds = 0;
      if (!(await this.give(key, run, "limit")) || gone()) return;
    }
    await this.go(
      key,
      run,
      `Results of the last steps:\n${reportSteps(steps, results)}`,
      page,
      picture,
    );
  }

  private async go(
    key: string,
    run: Run,
    report: string,
    page = 1,
    asked = false,
  ) {
    const turn = run.id;
    const gone = () => run.id !== turn || this.runs.get(key) !== run;
    const words = this.words;
    this.set(key, run, { phase: "thinking", note: words?.thinking ?? "" });
    const files: TurnFile[] = [];
    let view: PageView | null = null;
    let news = report;
    const { tab } = run;
    if (tab) {
      try {
        view = await this.api.look(tab, page);
        if (gone()) return;
        if ((asked || (view.drawn && page === 1)) && !view.empty) {
          const bytes = await this.api.picture(tab, true);
          files.push({
            name: "page.jpg",
            mime_type: "image/jpeg",
            data: encode(bytes),
            size: bytes.length,
          });
        }
      } catch (error) {
        if (error === "closed")
          news += "\nThis site is closed to you. Only the user works here.";
        else if (!view) news += "\nThe page could not be read. Try reload.";
      }
    }
    if (gone()) return;
    const guide =
      run.rounds > 0 && run.rounds % REMIND === 0
        ? [
            textFile(
              PROTOCOL_FILE,
              browserGuide(this.tabs(run.desk, key), true, this.placeOf(run.desk)),
            ),
          ]
        : [];
    const sent = this.chats.send(key, {
      message: "Continue.",
      model: run.model,
      files: [
        ...guide,
        textFile(
          RESULTS_FILE,
          `${news}\n\n${describePage(view, this.tabs(run.desk, key), tab ?? undefined, files.length > 0)}`,
        ),
        ...files,
      ],
    });
    if (!sent) this.end(key, "off");
  }

  private async step(
    key: string,
    run: Run,
    step: BrowserStep,
    gone: () => boolean,
  ): Promise<StepResult> {
    const { tool, act, note } = step;
    const { store, port } = run.desk;
    if (tool === "invalid") return { state: "failed", note: step.problem };
    if (tool === "user") {
      const back = await this.give(key, run, "asked", note);
      return { state: back ? "person" : "failed", note: "" };
    }
    this.set(key, run, { phase: "acting", note });
    if (tool === "tab" || tool === "close") {
      const tabs = this.tabs(run.desk, key);
      const chosen =
        typeof act.tab === "number" ? tabs[act.tab - 1]?.id : run.tab;
      if (!chosen) return { state: "failed", note: "there is no such tab" };
      if (this.taken(chosen, key))
        return { state: "failed", note: "another chat works in this tab" };
      if (tool === "tab") {
        this.point(key, run, chosen);
        return { state: "done", note: "" };
      }
      if (chosen === run.tab) run.tab = null;
      this.shown.delete(chosen);
      port.close(chosen);
      if (!run.tab) {
        const next = this.tabs(run.desk, key).find(
          (item) => item.id !== chosen && !this.taken(item.id, key),
        );
        if (next) this.point(key, run, next.id);
      }
      return { state: "done", note: "" };
    }
    if (this.gate && acting.includes(tool)) {
      const site = hostOf(
        tool === "open"
          ? String(act.url)
          : run.tab
            ? store.get(run.tab).url
            : "",
      );
      const passed = this.passed.get(key) ?? new Set<string>();
      if (site && !this.gate.free(site) && !passed.has(site)) {
        const yes = await this.confirm(key, run, note, site);
        if (gone()) return { state: "failed", note: "" };
        if (!yes) return { state: "declined", note: "" };
        this.passed.set(key, passed.add(site));
        this.set(key, run, { phase: "acting", note });
      }
    }
    if (tool === "open" && (act.fresh === true || !run.tab)) {
      const tab = await port.open();
      await store.ensure(tab);
      if (gone()) return { state: "failed", note: "" };
      this.point(key, run, tab);
    }
    const { tab } = run;
    if (!tab) return { state: "failed", note: "no tab is open, use open" };
    await store.ensure(tab);
    await this.hold();
    if (tool === "back" || tool === "forward" || tool === "reload") {
      await store.go(tab, { step: tool });
      await this.wait(900);
      return { state: "done", note: "" };
    }
    const { fresh: _fresh, ...rest } = act;
    const input = { note, risk: step.risk };
    let outcome = await this.api.act(tab, rest, { ...input, approved: false });
    if (gone()) return { state: "failed", note: "" };
    if (outcome.state === "ask") {
      const what = [...new Set([note, outcome.note])].filter(Boolean);
      const yes = await this.confirm(key, run, what.join("\n"));
      if (gone()) return { state: "failed", note: "" };
      if (!yes) return { state: "declined", note: "" };
      this.set(key, run, { phase: "acting", note });
      outcome = await this.api.act(tab, rest, { ...input, approved: true });
    }
    if (outcome.state === "person") {
      const reason: HandsReason =
        outcome.note === "file" || outcome.note === "closed"
          ? outcome.note
          : "private";
      const back = await this.give(key, run, reason, note);
      return { state: back ? "person" : "failed", note: "" };
    }
    return toResult(outcome);
  }

  private confirm(
    key: string,
    run: Run,
    ask: string,
    site = "",
  ): Promise<boolean> {
    return new Promise((resolve) => {
      this.answers.set(key, (yes) => {
        this.answers.delete(key);
        resolve(yes);
      });
      this.set(key, run, { phase: "asking", ask, site });
    });
  }

  private give(
    key: string,
    run: Run,
    hands: HandsReason,
    note = "",
  ): Promise<boolean> {
    const turn = run.id;
    return new Promise((resolve) => {
      this.returns.set(key, () => {
        this.returns.delete(key);
        const last = this.chats.get(key)?.messages.at(-1);
        if (last) run.handled = last.key;
        resolve(run.id === turn);
      });
      this.set(key, run, { phase: "hands", hands, note });
    });
  }

  private point(key: string, run: Run, tab: string) {
    if (run.tab && run.tab !== tab) this.hide(run.tab);
    run.tab = tab;
    run.desk.port.show(tab, key);
    const task = this.tasks.get(key);
    if (task) this.set(key, run, task);
  }

  private placeOf(desk: Desk): BrowserPlace {
    return desk === this.chrome ? "chrome" : this.place;
  }

  private hold() {
    const held = this.held();
    return Promise.all(
      this.desks().map((desk) =>
        desk.store.hold(held.filter((tab) => this.deskOf(tab) === desk)),
      ),
    );
  }

  private tabs({ store, port }: Desk, key: string): readonly OpenTab[] {
    return (port.ids?.(key) ?? store.ids()).map((id) => {
      const { title, url } = store.get(id);
      return { id, title, url };
    });
  }

  private held(): readonly string[] {
    return [...this.tasks.values()].flatMap(({ tab }) => (tab ? [tab] : []));
  }

  private set(key: string, run: Run, patch: Partial<BrowserTask>) {
    this.tasks.set(key, {
      phase: "thinking",
      note: "",
      ask: "",
      site: "",
      hands: null,
      ...patch,
      tab: run.tab,
    });
    void this.hold();
    this.emit();
    this.present(key);
    if (run.tab) void this.hear(run.tab);
  }

  private present(key: string) {
    const task = this.tasks.get(key);
    const { words } = this;
    if (!task?.tab || !words || !this.pageOf(task.tab).live) return;
    const { phase, note } = task;
    this.draw(task.tab, {
      state: phase === "asking" ? "ask" : phase === "hands" ? "hands" : "work",
      frame: this.place !== "panel",
      busy: phase === "thinking",
      calm: this.calm(),
      title:
        phase === "asking"
          ? words.deciding
          : phase === "hands"
            ? words.yours
            : words.working,
      step: note,
      stop: words.stop,
      go: phase === "hands" ? words.go : "",
    });
  }

  private draw(tab: string, state: Shown) {
    if (JSON.stringify(this.shown.get(tab)) === JSON.stringify(state)) return;
    this.shown.set(tab, state);
    void this.api.show(tab, state).catch(quiet);
  }

  private hide(tab: string, done = false) {
    const last = this.shown.get(tab);
    this.shown.delete(tab);
    if (!last || !this.pageOf(tab).live) return;
    void this.api
      .show(tab, {
        ...last,
        state: done ? "done" : "off",
        busy: false,
        title: done ? (this.words?.done ?? "") : last.title,
        step: "",
        stop: "",
        go: "",
      })
      .catch(quiet);
  }

  private end(key: string, how: "done" | "off") {
    const tab = this.tasks.get(key)?.tab;
    this.tasks.delete(key);
    if (tab) this.hide(tab, how === "done");
    void this.hold();
    this.emit();
  }

  private async hear(tab: string) {
    if (this.ears.has(tab)) return;
    this.ears.add(tab);
    const owner = () =>
      [...this.tasks].find(([, task]) => task.tab === tab)?.[0];
    try {
      while (owner()) {
        const wish = this.pageOf(tab).live
          ? await this.api.hear(tab).catch(() => undefined)
          : undefined;
        const key = owner();
        if (key && wish) this.obey(key, wish);
        else if (wish === undefined) await this.wait(350);
      }
    } finally {
      this.ears.delete(tab);
    }
  }

  private obey(key: string, wish: Wish) {
    if (wish === "stop") this.stop(key);
    else if (wish === "take") this.take(key);
    else this.resume(key);
  }

  private mark(id: string, mark: StepMark) {
    this.marks = { ...this.marks, [id]: mark };
    this.emit();
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}
