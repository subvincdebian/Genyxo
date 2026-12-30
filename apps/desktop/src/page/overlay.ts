import type { Spot } from "./dom.ts";
import sheet from "./overlay.css?inline";

export type Shown = Readonly<{
  state: "work" | "ask" | "hands" | "done" | "off";
  frame: boolean;
  busy: boolean;
  calm: boolean;
  title: string;
  step: string;
  stop: string;
  go: string;
}>;
type Wish = "stop" | "take" | "go";
type Point = Readonly<{ x: number; y: number }>;

const markup = `<div class="root" data-state="off"><i class="glow"></i><i class="edge"></i><i class="target"></i><div class="cursor" aria-hidden="true"><i class="halo"></i><i class="ripple"></i><svg class="arrow" viewBox="0 0 27 29"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a5f8e4"/><stop offset=".5" stop-color="#5ee0c4"/><stop offset="1" stop-color="#2f9fd0"/></linearGradient></defs><path d="M4.1 3.3c-.5-1.3.8-2.6 2.1-2.1l17.6 6.9c1.5.6 1.4 2.7-.1 3.2l-7 2.1c-.5.2-.9.5-1.1 1l-2.7 6.900c-.6 1.500-2.700 1.400-3.200-.1z" fill="url(#g)" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg><span class="say"></span></div><div class="pill"><i class="orb"></i><span class="words" role="status" aria-live="polite"><b class="name"></b></span><span class="step"></span><button type="button" class="stop"></button><button type="button" class="main go"></button></div></div>`;
export const layout: Readonly<Record<string, string>> = {
  all: "initial",
  position: "fixed",
  inset: "0",
  display: "block",
  width: "auto",
  height: "auto",
  margin: "0",
  padding: "0",
  border: "0",
  overflow: "hidden",
  background: "none",
  "pointer-events": "none",
  "z-index": "2147483647",
  "color-scheme": "dark",
};
const LIFE = 1_500;

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export class Overlay {
  readonly host: HTMLElement;
  private readonly root: HTMLElement;
  private readonly cursor: HTMLElement;
  private readonly wish: (wish: Wish) => void;
  private at: Point | null = null;
  private spot: Spot | null = null;
  private calm = false;
  private state: Shown["state"] = "off";
  private ending: ReturnType<typeof setTimeout> | undefined;

  constructor(wish: (wish: Wish) => void) {
    this.wish = wish;
    this.host = document.createElement("genyxo-agent");
    for (const [name, value] of Object.entries(layout))
      this.host.style.setProperty(name, value, "important");
    this.host.setAttribute("popover", "manual");
    const shadow = this.host.attachShadow({ mode: "closed" });
    const rules = new CSSStyleSheet();
    rules.replaceSync(sheet);
    shadow.adoptedStyleSheets = [rules];
    const page = new DOMParser().parseFromString(markup, "text/html");
    const root = page.querySelector<HTMLElement>(".root");
    if (!root) throw new Error("overlay");
    this.root = document.adoptNode(root);
    shadow.append(this.root);
    this.cursor = this.part("cursor");
    for (const [name, value] of [
      ["stop", "stop"],
      ["go", "go"],
    ] as const)
      this.part(name).addEventListener("click", (event) => {
        if (event.isTrusted) this.wish(value);
      });
  }

  private part(name: string): HTMLElement {
    const found = this.root.querySelector<HTMLElement>(`.${name}`);
    if (!found) throw new Error(name);
    return found;
  }

  private raise() {
    const home = document.documentElement;
    if (this.host.parentNode !== home) home.append(this.host);
    try {
      if (this.host.matches(":popover-open")) {
        const covered = document.querySelector("dialog:modal, :popover-open");
        if (covered === this.host || !covered) return;
        this.host.hidePopover();
      }
      this.host.showPopover();
    } catch {
      return;
    }
  }

  show(next: Shown) {
    clearTimeout(this.ending);
    if (next.state === "off") {
      this.leave();
      return;
    }
    this.calm =
      next.calm || matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.raise();
    this.state = next.state;
    this.root.classList.toggle("is-calm", this.calm);
    this.root.dataset.state = next.state;
    this.root.toggleAttribute("data-frame", next.frame);
    this.root.toggleAttribute("data-busy", next.busy);
    this.part("pill").removeAttribute("data-gone");
    const name = this.part("name");
    if (name.textContent !== next.title) name.textContent = next.title;
    const step = this.part("step");
    if (step.textContent !== next.step) {
      step.textContent = next.step;
      step.classList.remove("is-new");
      void step.offsetWidth;
      step.classList.add("is-new");
    }
    const stop = this.part("stop");
    stop.textContent = next.stop;
    stop.hidden = !next.stop;
    const go = this.part("go");
    go.textContent = next.go;
    go.hidden = !next.go;
    if (next.busy || next.state !== "work") this.hush();
    if (next.state === "hands" || next.state === "done") this.mark(null);
    if (next.state === "done")
      this.ending = setTimeout(() => {
        this.part("pill").setAttribute("data-gone", "");
        this.root.removeAttribute("data-frame");
        this.root.dataset.state = "off";
        this.part("pill").style.display = "flex";
        this.ending = setTimeout(() => this.leave(), 460);
      }, LIFE);
  }

  private leave() {
    this.state = "off";
    this.root.dataset.state = "off";
    this.part("pill").style.removeProperty("display");
    this.mark(null);
    this.hush();
    this.cursor.removeAttribute("data-on");
    this.host.remove();
    this.at = null;
  }

  readonly active = () => this.state === "work";
  readonly shown = () => this.state !== "off";

  private hush() {
    this.part("say").removeAttribute("data-on");
  }

  private mark(spot: Spot | null) {
    this.spot = spot;
    const target = this.part("target");
    target.toggleAttribute("data-on", spot !== null);
    if (!spot) return;
    target.style.width = `${spot.width + 8}px`;
    target.style.height = `${spot.height + 8}px`;
    target.style.transform = `translate(${spot.x - 4}px, ${spot.y - 4}px)`;
  }

  private now(): Point {
    if (!this.at) return { x: innerWidth * 0.5, y: innerHeight * 0.62 };
    const value = new DOMMatrixReadOnly(
      getComputedStyle(this.cursor).transform,
    );
    return { x: value.m41, y: value.m42 };
  }

  async travel(to: Point, spot: Spot | null, note: string): Promise<void> {
    if (!this.shown()) return;
    this.raise();
    const from = this.now();
    const place = ({ x, y }: Point) => `translate(${x}px, ${y}px)`;
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    this.mark(null);
    this.hush();
    this.cursor.getAnimations().forEach((item) => {
      if (!(item instanceof CSSTransition)) item.cancel();
    });
    this.cursor.style.transform = place(to);
    this.cursor.setAttribute("data-on", "");
    this.at = to;
    if (distance > 4 && !this.calm && !document.hidden) {
      const bend = Math.min(70, distance * 0.16) * (to.x >= from.x ? -1 : 1);
      const middle = {
        x: (from.x + to.x) / 2 - ((to.y - from.y) / distance) * bend,
        y: (from.y + to.y) / 2 + ((to.x - from.x) / distance) * bend,
      };
      const path = Array.from({ length: 25 }, (_, index) => {
        const part = index / 24;
        const rest = 1 - part;
        return {
          transform: place({
            x:
              rest * rest * from.x +
              2 * rest * part * middle.x +
              part * part * to.x,
            y:
              rest * rest * from.y +
              2 * rest * part * middle.y +
              part * part * to.y,
          }),
        };
      });
      const time = Math.min(760, 240 + distance * 0.55);
      const move = this.cursor.animate(path, {
        duration: time,
        easing: "cubic-bezier(0.5, 0, 0.15, 1)",
      });
      await Promise.race([
        pause(time * 0.7).then(() => this.mark(spot)),
        move.finished.catch(() => {}),
      ]);
      await Promise.race([move.finished.catch(() => {}), pause(time)]);
    } else this.mark(spot);
    const say = this.part("say");
    say.textContent = note;
    this.cursor.toggleAttribute("data-left", to.x > innerWidth - 290);
    this.cursor.toggleAttribute("data-up", to.y > innerHeight - 120);
    say.toggleAttribute("data-on", note !== "");
    await pause(this.calm ? 60 : 160);
  }

  async press(double: boolean): Promise<void> {
    if (!this.shown() || !this.at) return;
    for (let count = double ? 2 : 1; count > 0; count -= 1) {
      this.cursor.setAttribute("data-press", "");
      if (!this.calm)
        this.part("ripple").animate(
          [
            { opacity: 0.95, transform: "scale(0.3)" },
            { opacity: 0, transform: "scale(1.45)" },
          ],
          { duration: 460, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
        );
      await pause(95);
      this.cursor.removeAttribute("data-press");
      if (count > 1) await pause(70);
    }
  }

  follow(spot: Spot | null) {
    if (this.spot && spot) this.mark(spot);
    else if (!spot) this.mark(null);
  }

  veil(on: boolean) {
    this.host.style.setProperty("opacity", on ? "0" : "1", "important");
  }
}
