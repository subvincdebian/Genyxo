import { open } from "./settings.ts";
import type { Tabs } from "./tabs.ts";

type Row = Record<string, unknown>;
type PageCalls = Readonly<
  Record<string, ((input: unknown) => unknown) | undefined>
>;

const WIDTH = 1_200;
const TRIES = 4;
const LOAD = 9_000;
const BAR = 450;
const calls: readonly string[] = [
  "aim",
  "focused",
  "hear",
  "insert",
  "key",
  "look",
  "ready",
  "scroll",
  "select",
  "settle",
  "show",
  "tap",
  "veil",
  "wait",
];
const strokes: readonly string[] = [
  "Input.dispatchMouseEvent",
  "Input.dispatchKeyEvent",
  "Input.insertText",
];

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function inPage(name: string, input: unknown) {
  const page = (globalThis as unknown as { genyxoPage?: PageCalls }).genyxoPage;
  if (!page) return { absent: true, value: null };
  return { absent: false, value: (await page[name]?.(input)) ?? null };
}

export class Hands {
  private readonly tabs: Tabs;
  private readonly linked = new Map<number, Promise<boolean>>();
  private readonly stops = new Map<number, () => void>();
  private readonly stopped = new Set<number>();
  private held: ReadonlySet<number> = new Set();

  constructor(tabs: Tabs) {
    this.tabs = tabs;
    tabs.held = (tab) => this.held.has(tab);
    chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
      if (tabId === undefined) return;
      this.linked.delete(tabId);
      if (reason !== "canceled_by_user" || !this.held.has(tabId)) return;
      const stop = this.stops.get(tabId);
      if (stop) stop();
      else this.stopped.add(tabId);
    });
  }

  async hold(list: readonly number[]) {
    this.held = new Set(list);
    for (const tab of this.linked.keys())
      if (!this.held.has(tab)) await this.release(tab);
    for (const tab of this.stopped)
      if (!this.held.has(tab)) this.stopped.delete(tab);
    return true;
  }

  async page(tab: number, name: string, input: unknown): Promise<unknown> {
    if (!calls.includes(name)) throw "denied";
    if (name !== "hear") return this.run(tab, name, input);
    if (this.stopped.delete(tab)) return "stop";
    const stop = new Promise<string>((resolve) =>
      this.stops.set(tab, () => resolve("stop")),
    );
    try {
      return await Promise.race([this.run(tab, name, input), stop]);
    } finally {
      this.stops.delete(tab);
    }
  }

  private async run(tab: number, name: string, input: unknown) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const ask = () =>
          chrome.scripting.executeScript({
            target: { tabId: tab },
            func: inPage,
            args: [name, input ?? null],
          });
        let [answer] = await ask();
        if (answer?.result?.absent) {
          await chrome.scripting.executeScript({
            target: { tabId: tab },
            files: ["page.js"],
          });
          [answer] = await ask();
        }
        if (!answer?.result) throw new Error("gone");
        return answer.result.value;
      } catch (error) {
        const why = error instanceof Error ? error.message : "";
        if (/cannot be scripted|Cannot access|policy/i.test(why)) throw "closed";
        if (attempt === TRIES || !this.repeatable(name)) throw "failed";
        await pause(250 * attempt);
        await this.tabs.check(tab);
      }
    }
  }

  private readonly repeatable = (name: string) =>
    !["insert", "tap", "key", "select"].includes(name);

  ready(tab: number): Promise<boolean> {
    const known = this.linked.get(tab);
    if (known) return known;
    const first = this.linked.size === 0;
    const made = chrome.debugger.attach({ tabId: tab }, "1.3").then(
      async () => {
        await this.command(tab, "Emulation.setFocusEmulationEnabled", {
          enabled: true,
        });
        if (first) await pause(BAR);
        return true;
      },
      () => {
        this.linked.delete(tab);
        return false;
      },
    );
    this.linked.set(tab, made);
    return made;
  }

  private async release(tab: number) {
    this.linked.delete(tab);
    await chrome.debugger.detach({ tabId: tab }).catch(() => undefined);
  }

  private command(tab: number, method: string, input: unknown) {
    return chrome.debugger.sendCommand({ tabId: tab }, method, input);
  }

  async strike(tab: number, steps: unknown) {
    if (!Array.isArray(steps) || !this.held.has(tab)) throw "denied";
    for (const step of steps as unknown[]) {
      const [method, input] = Array.isArray(step) ? (step as unknown[]) : [];
      if (typeof method !== "string" || !strokes.includes(method))
        throw "denied";
      await this.command(tab, method, input);
    }
    return true;
  }

  async picture(tab: number): Promise<string> {
    const had = this.linked.has(tab);
    if (!(await this.ready(tab))) throw "failed";
    try {
      const metrics = (await this.command(
        tab,
        "Page.getLayoutMetrics",
        {},
      )) as Readonly<{ cssVisualViewport: Record<string, number> }>;
      const view = metrics.cssVisualViewport;
      const taken = (await this.command(tab, "Page.captureScreenshot", {
        format: "jpeg",
        quality: 80,
        optimizeForSpeed: true,
        clip: {
          x: view.pageX,
          y: view.pageY,
          width: view.clientWidth,
          height: view.clientHeight,
          scale: Math.min(1, WIDTH / view.clientWidth),
        },
      })) as Row;
      return String(taken.data);
    } finally {
      if (!had && !this.held.has(tab)) await this.release(tab);
    }
  }

  async load(tab: number, url: string) {
    if (!open(url, this.tabs.settings.closed)) throw "closed";
    const done = this.arrived(tab);
    await chrome.tabs.update(tab, { url });
    await done;
    return true;
  }

  async step(tab: number, step: "back" | "forward" | "reload") {
    const done = this.arrived(tab, 2_500);
    if (step === "reload") await chrome.tabs.reload(tab);
    else
      await (step === "back"
        ? chrome.tabs.goBack(tab)
        : chrome.tabs.goForward(tab)
      ).catch(() => undefined);
    await done;
    return true;
  }

  private arrived(tab: number, limit = LOAD) {
    return new Promise<void>((resolve) => {
      let began = false;
      const end = () => {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(watch);
        resolve();
      };
      const watch = (id: number, change: chrome.tabs.Change) => {
        if (id !== tab) return;
        if (change.status === "loading") began = true;
        if (change.status === "complete" && began) end();
      };
      const timer = setTimeout(end, limit);
      chrome.tabs.onUpdated.addListener(watch);
    });
  }

  async focus(tab: number) {
    const page = await chrome.tabs.update(tab, { active: true });
    if (page) await chrome.windows.update(page.windowId, { focused: true });
    return true;
  }

  async close(tab: number) {
    if (this.tabs.own(tab)) await chrome.tabs.remove(tab).catch(() => undefined);
    else await this.tabs.release(tab);
    return true;
  }
}
