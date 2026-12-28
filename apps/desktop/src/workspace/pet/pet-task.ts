import type { TurnFile } from "../api.ts";
import { textFile } from "../attachments.ts";
import type { ChatStore } from "../chat-store.ts";
import { PROTOCOL_FILE, RESULTS_FILE, visibleProse } from "../code-agent.ts";
import {
  describeScreen,
  handsGuide,
  needsPicture,
  readHands,
  reportHands,
  type HandAction,
  type HandMode,
  type HandResult,
  type HandStep,
  type Seen,
} from "./control.ts";

export type TaskPhase =
  | "off"
  | "looking"
  | "thinking"
  | "planning"
  | "showing"
  | "acting"
  | "asking"
  | "paused";
export type Pause =
  "taken" | "limit" | "closed" | "access" | "off" | "reply" | "failed";
export type DoneStep = Readonly<{
  tool: HandAction["tool"] | "show";
  text: string;
  state: "done" | "declined" | "failed";
}>;
export type TaskState = Readonly<{
  phase: TaskPhase;
  mode: HandMode;
  plan: readonly string[];
  log: readonly DoneStep[];
  step: number;
  note: string;
  target: HandStep["spot"];
  press: boolean;
  ask: string;
  pause: Pause | null;
}>;
export type HandsApi = Readonly<{
  begin: (guide: boolean) => Promise<unknown>;
  hold: (on: boolean) => Promise<unknown>;
  end: () => Promise<unknown>;
  look: () => Promise<Seen>;
  picture: () => Promise<TurnFile>;
  act: (action: HandAction, approved: boolean) => Promise<HandResult>;
  clicked: (
    area: readonly [number, number, number, number],
  ) => Promise<boolean>;
}>;

const idle: TaskState = {
  phase: "off",
  mode: "do",
  plan: [],
  log: [],
  step: 0,
  note: "",
  target: null,
  press: false,
  ask: "",
  pause: null,
};
const REMIND = 10;
const NEAR = 6;
const DECLINED = "declined by the user";
const numbered = (steps: readonly string[]) =>
  steps.map((step, index) => `${index + 1}. ${step}`).join("\n");

function describeStep(action: HandAction, note: string): string {
  switch (action.tool) {
    case "click":
      return action.name || note;
    case "type":
      return action.text;
    case "press":
      return action.keys;
    case "open":
      return action.name;
    case "site":
      return action.url;
    case "window":
      return action.title;
    case "drag":
    case "scroll":
      return note;
  }
}
const pauses: readonly Pause[] = ["limit", "closed", "access", "off"];

export class PetTask {
  private readonly chats: ChatStore;
  private readonly hands: HandsApi;
  private readonly system: "Windows" | "Mac";
  private readonly travel: (
    target: HandStep["spot"],
    seen: Seen,
  ) => Promise<void>;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly listeners = new Set<() => void>();
  private state = idle;
  private run = 0;
  private key = "";
  private model = "auto";
  private spoken = false;
  private seen: Seen | null = null;
  private answer: ((yes: boolean) => void) | null = null;
  private choice: ((plan: readonly string[] | null) => void) | null = null;
  private forward: (() => void) | null = null;
  onDone: () => void = () => {};

  constructor(input: {
    chats: ChatStore;
    hands: HandsApi;
    system: "Windows" | "Mac";
    travel: (target: HandStep["spot"], seen: Seen) => Promise<void>;
    wait?: (ms: number) => Promise<void>;
  }) {
    this.chats = input.chats;
    this.hands = input.hands;
    this.system = input.system;
    this.travel = input.travel;
    this.wait =
      input.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly snapshot = () => this.state;
  readonly running = () =>
    this.state.phase !== "off" && this.state.phase !== "paused";
  get chat() {
    return this.key;
  }

  private set(patch: Partial<TaskState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  async start(input: {
    key: string;
    message: string;
    model: string;
    files?: readonly TurnFile[];
    spoken: boolean;
    mode?: HandMode;
    plan?: readonly string[];
    taught?: boolean;
  }) {
    const run = this.renew();
    this.key = input.key;
    this.model = input.model;
    this.spoken = input.spoken;
    this.seen = null;
    const plan = input.plan ?? [];
    this.set({
      ...idle,
      phase: "looking",
      mode: input.mode ?? "do",
      plan,
    });
    await this.idle(run);
    await this.work(
      run,
      input.message,
      input.files ?? [],
      plan.length
        ? input.taught
          ? `The user taught this task by doing it once. Reach the same result with these steps. Find elements by meaning: names, places and dates may have changed. Skip a step that is already done. When a step says to wait for the user, ask them to do it and stop.\n${numbered(plan)}`
          : `The user has already approved this plan:\n${numbered(plan)}`
        : "",
    );
  }

  async resume(message: string) {
    if (this.state.phase !== "paused") return;
    const run = this.renew();
    this.seen = null;
    this.set({ ...idle, ...this.kept(), phase: "looking" });
    await this.idle(run);
    await this.work(run, message, [], "The user asked to go on.");
  }

  taken() {
    if (this.running()) this.stop("taken");
  }

  stop(pause: Pause | null = null) {
    if (this.state.phase === "off") return;
    const thinking = this.chats.get(this.key)?.active;
    this.renew();
    if (thinking) void this.chats.stop(this.key);
    void this.hands.end().catch(() => {});
    this.set({
      ...idle,
      ...this.kept(),
      ...(pause ? { phase: "paused", pause } : {}),
    });
  }

  private kept() {
    const { mode, plan, log } = this.state;
    return { mode, plan, log };
  }

  reply(yes: boolean) {
    this.answer?.(yes);
  }

  choose(plan: readonly string[] | null) {
    this.choice?.(plan);
  }

  next() {
    this.forward?.();
  }

  private renew() {
    this.answer?.(false);
    this.answer = null;
    this.choice?.(null);
    this.choice = null;
    this.forward?.();
    this.forward = null;
    this.run += 1;
    return this.run;
  }

  private idle(run: number) {
    return new Promise<void>((resolve) => {
      const check = () => {
        if (this.run === run && this.chats.get(this.key)?.active) return;
        leave();
        resolve();
      };
      const leave = this.chats.subscribe(check);
      check();
    });
  }

  private async work(
    run: number,
    message: string,
    files: readonly TurnFile[],
    news: string,
  ) {
    const gone = () => this.run !== run;
    try {
      await this.hands.begin(this.state.mode === "show");
      let [words, extra, report, asked] = [message, files, news, false];
      for (let step = 1; !gone(); step += 1) {
        this.set({ phase: "looking", target: null, press: false, step });
        const seen = await this.hands.look();
        if (gone()) return;
        const picture = needsPicture(seen, this.seen, asked)
          ? [await this.hands.picture()]
          : [];
        if (gone()) return;
        this.seen = seen;
        const guide =
          step % REMIND === 1
            ? [
                textFile(
                  PROTOCOL_FILE,
                  handsGuide({
                    system: this.system,
                    mode: this.state.mode,
                    spoken: this.spoken,
                    planned: this.state.plan.length > 0,
                  }),
                ),
              ]
            : [];
        this.set({ phase: "thinking" });
        const sent = this.chats.send(this.key, {
          message: words,
          model: this.model,
          files: [
            ...guide,
            textFile(
              RESULTS_FILE,
              [report, describeScreen(seen, picture.length > 0)]
                .filter(Boolean)
                .join("\n\n"),
            ),
            ...picture,
            ...extra,
          ],
        });
        if (!sent) return this.stop("failed");
        await this.idle(run);
        if (gone()) return;
        const last = this.chats.get(this.key)?.messages.at(-1);
        if (last?.role !== "assistant" || last.status !== "done")
          return this.stop(last?.status === "stopped" ? "taken" : "reply");
        const steps = readHands(last.text, seen);
        if (!steps.length) {
          this.stop();
          this.onDone();
          return;
        }
        const results = await this.perform(
          run,
          steps,
          seen,
          visibleProse(last.text),
        );
        if (gone()) return;
        report = `Results of the last steps:\n${reportHands(steps, results)}`;
        asked = steps.some(({ action }) => action?.tool === "look");
        words = "Continue.";
        extra = [];
      }
    } catch (error) {
      if (gone()) return;
      this.stop(
        pauses.find((pause) => pause === error) ??
          (error === "stopped" ? "taken" : "failed"),
      );
    }
  }

  private async perform(
    run: number,
    steps: readonly HandStep[],
    seen: Seen,
    prose: string,
  ): Promise<readonly HandResult[]> {
    const results: HandResult[] = [];
    for (const { action, problem, note, risk, spot } of steps) {
      if (this.run !== run) return results;
      if (!action) {
        results.push({ state: "invalid", note: problem });
        return results;
      }
      if (action.tool === "plan") {
        const result = await this.agree(run, action.steps);
        return this.run === run ? [...results, result] : results;
      }
      if (action.tool === "show") {
        results.push(await this.point(run, note, spot, seen));
        return results;
      }
      if (action.tool === "wait" || action.tool === "look") {
        this.set({ phase: "acting", note, target: null, press: false });
        await this.wait(action.tool === "wait" ? 1_500 : 200);
        results.push({ state: "done", note: "" });
        continue;
      }
      if (this.state.mode === "show") {
        results.push({ state: "refused", note: "you can only show steps" });
        return results;
      }
      this.set({ phase: "acting", note, target: spot, press: false });
      await this.travel(spot, seen);
      if (this.run !== run) return results;
      if (!risk) this.set({ press: true });
      let result: HandResult = risk
        ? { state: "ask", note: "" }
        : await this.hands.act(action, false);
      if (result.state === "ask") {
        const real = action.tool === "site" ? action.url : result.note;
        const yes = await this.confirm(
          run,
          [...new Set([note || (real ? "" : prose), real])]
            .filter(Boolean)
            .join("\n"),
        );
        if (this.run !== run) return results;
        if (yes) this.set({ press: true });
        result = yes
          ? await this.hands.act(action, true)
          : { state: DECLINED, note: "" };
      }
      results.push(result);
      if (this.run !== run) return results;
      this.record({
        tool: action.tool,
        text: describeStep(action, note),
        state:
          result.state === "done"
            ? "done"
            : result.state === DECLINED
              ? "declined"
              : "failed",
      });
      if (result.state !== "done") return results;
      await this.wait(
        action.tool === "open" || action.tool === "site" ? 1_800 : 450,
      );
    }
    return results;
  }

  private record(step: DoneStep) {
    this.set({ log: [...this.state.log, step] });
  }

  private async agree(
    run: number,
    steps: readonly string[],
  ): Promise<HandResult> {
    await this.hands.hold(true);
    if (this.run !== run) return { state: "stopped", note: "" };
    const choice = new Promise<readonly string[] | null>((resolve) => {
      this.choice = resolve;
    });
    this.set({ phase: "planning", plan: steps, target: null, press: false });
    const plan = await choice;
    if (this.run !== run) return { state: "stopped", note: "" };
    this.choice = null;
    if (!plan?.length) {
      this.set({ plan: [] });
      this.stop();
      return { state: "stopped", note: "" };
    }
    this.set({ phase: "acting", plan });
    await this.hands.hold(false);
    return numbered(plan) === numbered(steps)
      ? { state: "accepted, go on", note: "" }
      : {
          state: "changed by the user, follow this plan",
          note: numbered(plan),
        };
  }

  private async point(
    run: number,
    note: string,
    spot: HandStep["spot"],
    seen: Seen,
  ): Promise<HandResult> {
    let moved = false;
    const button = new Promise<false>((resolve) => {
      this.forward = () => {
        moved = true;
        resolve(false);
      };
    });
    this.set({ phase: "showing", note, target: spot, press: false });
    await this.travel(spot, seen);
    const area = spot && [
      spot.x - seen.offset[0] - NEAR,
      spot.y - seen.offset[1] - NEAR,
      spot.width + NEAR * 2,
      spot.height + NEAR * 2,
    ];
    const click = async () => {
      while (area && !moved && this.run === run)
        if (await this.hands.clicked([area[0], area[1], area[2], area[3]]))
          return true;
      return button;
    };
    const clicked = await Promise.race([button, click()]);
    if (this.run !== run) return { state: "stopped", note: "" };
    this.forward = null;
    if (clicked) this.set({ press: true });
    this.record({ tool: "show", text: note, state: "done" });
    await this.wait(clicked ? 900 : 300);
    return {
      state: clicked ? "the user clicked it" : "the user says it is done",
      note: "",
    };
  }

  private async confirm(run: number, ask: string) {
    await this.hands.hold(true);
    if (this.run !== run) return false;
    const answer = new Promise<boolean>((resolve) => {
      this.answer = resolve;
    });
    this.set({ phase: "asking", ask, press: false });
    const yes = await answer;
    if (this.run !== run) return false;
    this.answer = null;
    this.set({ phase: "acting", ask: "" });
    await this.hands.hold(false);
    return yes;
  }
}
