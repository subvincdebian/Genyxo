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
  type HandResult,
  type HandStep,
  type Seen,
} from "./control.ts";

export type TaskPhase =
  "off" | "looking" | "thinking" | "acting" | "asking" | "paused";
export type Pause =
  "taken" | "limit" | "closed" | "access" | "off" | "reply" | "failed";
export type TaskState = Readonly<{
  phase: TaskPhase;
  step: number;
  note: string;
  target: HandStep["spot"];
  press: boolean;
  ask: string;
  pause: Pause | null;
}>;
export type HandsApi = Readonly<{
  begin: () => Promise<unknown>;
  hold: (on: boolean) => Promise<unknown>;
  end: () => Promise<unknown>;
  look: () => Promise<Seen>;
  picture: () => Promise<TurnFile>;
  act: (action: HandAction, approved: boolean) => Promise<HandResult>;
}>;

const idle: TaskState = {
  phase: "off",
  step: 0,
  note: "",
  target: null,
  press: false,
  ask: "",
  pause: null,
};
const REMIND = 10;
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
  }) {
    const run = this.renew();
    this.key = input.key;
    this.model = input.model;
    this.spoken = input.spoken;
    this.seen = null;
    this.set({ ...idle, phase: "looking" });
    await this.idle(run);
    await this.work(run, input.message, input.files ?? [], "");
  }

  async resume(message: string) {
    if (this.state.phase !== "paused") return;
    const run = this.renew();
    this.seen = null;
    this.set({ ...idle, phase: "looking" });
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
    this.set({ ...idle, ...(pause ? { phase: "paused", pause } : {}) });
  }

  reply(yes: boolean) {
    this.answer?.(yes);
  }

  private renew() {
    this.answer?.(false);
    this.answer = null;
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
      await this.hands.begin();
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
            ? [textFile(PROTOCOL_FILE, handsGuide(this.system, this.spoken))]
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
      if (action.tool === "wait" || action.tool === "look") {
        this.set({ phase: "acting", note, target: null, press: false });
        await this.wait(action.tool === "wait" ? 1_500 : 200);
        results.push({ state: "done", note: "" });
        continue;
      }
      this.set({ phase: "acting", note, target: spot, press: false });
      await this.travel(spot, seen);
      if (this.run !== run) return results;
      if (!risk) this.set({ press: true });
      let result: HandResult = risk
        ? { state: "ask", note: "" }
        : await this.hands.act(action, false);
      if (result.state === "ask") {
        const yes = await this.confirm(run, note || result.note || prose);
        if (this.run !== run) return results;
        if (yes) this.set({ press: true });
        result = yes
          ? await this.hands.act(action, true)
          : { state: "declined by the user", note: "" };
      }
      results.push(result);
      if (result.state !== "done") return results;
      await this.wait(
        action.tool === "open" || action.tool === "site" ? 1_800 : 450,
      );
    }
    return results;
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
