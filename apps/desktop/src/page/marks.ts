import {
  clean,
  deepest,
  editable,
  focusedElement,
  scroller,
  spotOf,
} from "./dom.ts";
import { Card, make } from "./mark-card.ts";
import { htmlOf, probe, selectorOf, stylesOf, titleOf } from "./mark-facts.ts";
import type {
  Box,
  Mark,
  MarkFact,
  MarkPack,
  MarkState,
  MarkWish,
  MarkWords,
  Point,
  Styles,
  Tool,
} from "./mark-types.ts";
import sheet from "./marks.css?inline";
import { layout } from "./overlay.ts";

const NS = "http://www.w3.org/2000/svg";
const DRAG = 5;
const REACH = 6;
const PIN = 11;
const LINE = 1.25;
const MOST = 60;
const drawn = new Set<Mark["kind"]>([
  "pen",
  "line",
  "arrow",
  "rect",
  "oval",
  "text",
]);
const numbered = (mark: Mark) => !drawn.has(mark.kind);

const boxOf = (points: readonly Point[]): Box => {
  const across = points.map(({ x }) => x);
  const down = points.map(({ y }) => y);
  const [x, y] = [Math.min(...across), Math.min(...down)];
  return {
    x,
    y,
    width: Math.max(...across) - x,
    height: Math.max(...down) - y,
  };
};
const corner = (box: Box): Point => ({
  x: box.x + box.width,
  y: box.y + box.height,
});
const draw = <K extends keyof SVGElementTagNameMap>(
  name: K,
  facts: Readonly<Record<string, string | number>>,
): SVGElementTagNameMap[K] => {
  const shape = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(facts))
    shape.setAttribute(key, String(value));
  return shape;
};

function pathOf({ kind, points, width }: Mark): string {
  const [first, ...rest] = points;
  const last = rest.at(-1) ?? first;
  if (kind === "pen") {
    if (rest.length < 2)
      return `M${first.x} ${first.y}L${last.x + 0.1} ${last.y}`;
    let path = `M${first.x} ${first.y}`;
    for (let index = 0; index < rest.length - 1; index += 1) {
      const [now, next] = [rest[index], rest[index + 1]];
      path += `Q${now.x} ${now.y} ${(now.x + next.x) / 2} ${(now.y + next.y) / 2}`;
    }
    return `${path}L${last.x} ${last.y}`;
  }
  if (kind === "rect")
    return `M${first.x} ${first.y}H${last.x}V${last.y}H${first.x}Z`;
  if (kind === "oval") {
    const { x, y, width: wide, height } = boxOf(points);
    const [rx, ry] = [wide / 2, height / 2];
    return `M${x} ${y + ry}a${rx} ${ry} 0 1 0 ${wide} 0a${rx} ${ry} 0 1 0 ${-wide} 0Z`;
  }
  const line = `M${first.x} ${first.y}L${last.x} ${last.y}`;
  if (kind !== "arrow") return line;
  const turn = Math.atan2(last.y - first.y, last.x - first.x);
  const size = 9 + width * 2.2;
  const wing = (side: number) =>
    `M${last.x} ${last.y}L${last.x - size * Math.cos(turn + side)} ${last.y - size * Math.sin(turn + side)}`;
  return line + wing(0.5) + wing(-0.5);
}

const measure = document.createElement("canvas").getContext("2d");
function textBox({ points: [at], text, size }: Mark): Box {
  const lines = text.split("\n");
  if (measure) measure.font = `600 ${size}px system-ui, sans-serif`;
  return {
    ...at,
    width: Math.max(
      12,
      ...lines.map((line) => measure?.measureText(line).width ?? size),
    ),
    height: lines.length * size * LINE,
  };
}
const frameOf = (mark: Mark) =>
  mark.kind === "text" ? textBox(mark) : boxOf(mark.points);

type Drag =
  | { kind: "new"; start: Point; shift: boolean }
  | { kind: "pick"; start: Point; moved: boolean }
  | { kind: "move"; start: Point; mark: Mark }
  | { kind: "size"; fixed: Point; from: Point; mark: Mark };

export class Marks {
  readonly host: HTMLElement;
  private readonly root: HTMLElement;
  private readonly glass: HTMLElement;
  private readonly art: SVGSVGElement;
  private readonly pins: HTMLElement;
  private readonly aim: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly frame: HTMLElement;
  private readonly tip: HTMLElement;
  private words: MarkWords | null = null;
  private marks: readonly Mark[] = [];
  private settled: readonly Mark[] = [];
  private past: (readonly Mark[])[] = [];
  private future: (readonly Mark[])[] = [];
  private readonly touched = new Map<
    Element,
    Map<string, readonly [string, string]>
  >();
  private tool: Tool = "pick";
  private ink = { colour: "#ff453a", width: 3 };
  private serial = 0;
  private turn = 0;
  private wish: MarkWish | null = null;
  private listener: (() => void) | null = null;
  private drag: Drag | null = null;
  private fresh: Mark | null = null;
  private hover: Element | null = null;
  private chosen: number | null = null;
  private card: { id: number; view: Card } | null = null;
  private typing: { field: HTMLTextAreaElement; id: number | null } | null =
    null;
  private wide = false;
  private hidden = false;
  private before = false;
  private through = false;
  private shooting = false;
  private pulse = 0;
  private pointer: Point | null = null;
  private seen = "";

  constructor() {
    this.host = document.createElement("genyxo-marks");
    for (const [name, value] of Object.entries(layout))
      this.host.style.setProperty(name, value, "important");
    this.host.setAttribute("popover", "manual");
    const shadow = this.host.attachShadow({ mode: "closed" });
    const rules = new CSSStyleSheet();
    rules.replaceSync(sheet);
    shadow.adoptedStyleSheets = [rules];
    this.root = make("div", "root");
    this.glass = make("div", "glass");
    this.art = draw("svg", { class: "art", "aria-hidden": "true" });
    this.pins = make("div", "pins");
    this.aim = make("div", "aim");
    this.tag = make("span", "tag");
    this.aim.append(this.tag);
    this.frame = make("div", "frame");
    for (const name of ["nw", "ne", "sw", "se"])
      this.frame.append(make("i", name));
    this.tip = make("p", "tip");
    this.tip.setAttribute("role", "status");
    this.root.append(
      this.glass,
      this.art,
      this.aim,
      this.pins,
      this.frame,
      this.tip,
    );
    shadow.append(this.root);
    for (const kind of [
      "keydown",
      "keyup",
      "keypress",
      "beforeinput",
      "input",
      "change",
      "paste",
      "copy",
      "cut",
      "pointerdown",
      "pointerup",
      "pointermove",
      "mousedown",
      "mouseup",
      "click",
      "dblclick",
      "contextmenu",
      "focusin",
      "focusout",
    ])
      shadow.addEventListener(kind, (event) => event.stopPropagation());
    this.glass.addEventListener("pointerdown", (event) => this.press(event));
    this.art.addEventListener("pointerdown", (event) => this.press(event));
    this.art.addEventListener("dblclick", (event) => this.retype(event));
    this.frame.addEventListener("pointerdown", (event) => this.pull(event));
    this.glass.addEventListener("pointermove", (event) => this.track(event));
    for (const kind of ["pointerup", "pointercancel"] as const)
      this.glass.addEventListener(kind, () => this.release());
    this.glass.addEventListener("pointerleave", () => {
      if (!this.drag) this.point(null);
    });
    this.glass.addEventListener(
      "wheel",
      (event) => {
        const under = this.under(event.clientX, event.clientY);
        const box = under && scroller(under);
        this.point(null);
        if (!box || box === document.scrollingElement) return;
        event.preventDefault();
        box.scrollBy(event.deltaX, event.deltaY);
      },
      { passive: false },
    );
  }

  readonly on = () => this.words !== null;

  start(words: MarkWords, calm: boolean) {
    const again = this.on();
    this.words = words;
    this.root.classList.toggle(
      "is-calm",
      calm || matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    this.tip.textContent = words.hint;
    this.raise();
    if (again) return this.tell();
    window.addEventListener("keydown", this.key, { capture: true });
    window.addEventListener("keyup", this.lift, { capture: true });
    window.addEventListener("blur", this.lift);
    this.tick();
    this.paint();
  }

  stop() {
    if (!this.on()) return;
    this.words = null;
    window.removeEventListener("keydown", this.key, { capture: true });
    window.removeEventListener("keyup", this.lift, { capture: true });
    window.removeEventListener("blur", this.lift);
    cancelAnimationFrame(this.pulse);
    this.close();
    this.typing?.field.remove();
    this.typing = null;
    this.marks = [];
    this.settled = [];
    this.past = [];
    this.future = [];
    this.chosen = null;
    this.fresh = null;
    this.drag = null;
    this.hidden = false;
    this.before = false;
    this.through = false;
    this.shooting = false;
    this.tool = "pick";
    this.wish = null;
    this.dress();
    this.host.remove();
    this.tell();
  }

  state(): MarkState {
    const { wish } = this;
    this.wish = null;
    return {
      on: this.on(),
      turn: this.turn,
      tool: this.tool,
      count: this.marks.length,
      undo: this.past.length > 0 || this.marks !== this.settled,
      redo: this.future.length > 0,
      wish,
    };
  }

  async wait(since: number, limit: number): Promise<MarkState> {
    if (this.turn === since && !this.wish)
      await Promise.race([
        new Promise<void>((resolve) => {
          this.listener = resolve;
        }),
        new Promise<void>((resolve) => setTimeout(resolve, limit)),
      ]);
    this.listener = null;
    return this.state();
  }

  private tell(wish: MarkWish | null = null) {
    this.turn += 1;
    if (wish) this.wish = wish;
    this.listener?.();
  }

  private raise() {
    const home = document.documentElement;
    if (this.host.parentNode !== home) home.append(this.host);
    try {
      const covered = document.querySelector("dialog:modal");
      if (this.host.matches(":popover-open")) {
        if (!covered || covered.contains(this.host)) return;
        this.host.hidePopover();
      }
      this.host.showPopover();
    } catch {
      return;
    }
  }

  use(tool: Tool) {
    this.finishText();
    this.close();
    this.tool = tool;
    this.chosen = null;
    this.point(null);
    this.paint();
    this.tell();
  }

  dye(colour: string, width: number) {
    this.ink = { colour, width };
    const { chosen } = this;
    if (chosen !== null) {
      this.change(chosen, { colour, width });
      this.commit();
    }
    if (this.typing) this.typing.field.style.color = colour;
  }

  hide(on: boolean) {
    this.close();
    this.hidden = on;
    this.paint();
  }

  show(before: boolean) {
    this.before = before;
    this.dress();
    this.paint();
  }

  say(text: string) {
    if (this.typing) {
      const { field } = this.typing;
      field.value = `${field.value.trimEnd()} ${text}`.trim();
      field.focus();
    } else this.card?.view.say(text);
  }

  private change(id: number, patch: Partial<Mark>) {
    this.marks = this.marks.map((mark) =>
      mark.id === id ? { ...mark, ...patch } : mark,
    );
    this.dress();
    this.paint();
  }

  private commit() {
    if (this.marks === this.settled) return;
    const same =
      this.marks.length === this.settled.length &&
      this.marks.every((mark, index) => {
        const old = this.settled[index];
        return (Object.keys(mark) as (keyof Mark)[]).every(
          (key) =>
            mark[key] === old[key] ||
            JSON.stringify(mark[key]) === JSON.stringify(old[key]),
        );
      });
    if (!same) {
      this.past = [...this.past.slice(-99), this.settled];
      this.future = [];
    }
    this.settled = this.marks;
    this.tell();
  }

  private travel(from: (readonly Mark[])[], to: (readonly Mark[])[]) {
    const next = from.pop();
    if (!next) return;
    to.push(this.settled);
    this.settled = next;
    this.marks = next;
    this.chosen = null;
    this.dress();
    this.paint();
    this.tell();
  }

  undo() {
    this.finishText();
    this.close();
    this.travel(this.past, this.future);
  }

  redo() {
    this.finishText();
    this.close();
    this.travel(this.future, this.past);
  }

  clear() {
    this.typing?.field.remove();
    this.typing = null;
    this.close();
    this.marks = [];
    this.chosen = null;
    this.dress();
    this.paint();
    this.commit();
  }

  private remove(id: number) {
    this.closeCard();
    this.marks = this.marks.filter((mark) => mark.id !== id);
    this.chosen = null;
    this.dress();
    this.paint();
    this.commit();
  }

  private add(kind: Mark["kind"], points: readonly Point[]): Mark {
    this.serial += 1;
    return {
      id: this.serial,
      kind,
      points,
      colour: this.ink.colour,
      width: this.ink.width,
      size: 12 + this.ink.width * 3,
      text: "",
      note: "",
      element: null,
      from: {},
      styles: {},
    };
  }

  private keep(mark: Mark) {
    if (this.marks.length >= MOST) return false;
    this.marks = [...this.marks, mark];
    this.paint();
    return true;
  }

  private dress() {
    const wanted = new Map<Element, Styles>();
    if (!this.before)
      for (const { element, styles } of this.marks)
        if (element && Object.keys(styles).length) wanted.set(element, styles);
    for (const [element, old] of this.touched) {
      const { style } = element as HTMLElement;
      for (const [name, [value, weight]] of old)
        if (wanted.get(element)?.[name] === undefined) {
          if (value) style.setProperty(name, value, weight);
          else style.removeProperty(name);
          old.delete(name);
        }
      if (!old.size) {
        this.touched.delete(element);
        if (!element.getAttribute("style")) element.removeAttribute("style");
      }
    }
    for (const [element, styles] of wanted) {
      const { style } = element as HTMLElement;
      const old = this.touched.get(element) ?? new Map();
      this.touched.set(element, old);
      for (const [name, value] of Object.entries(styles)) {
        if (!old.has(name))
          old.set(name, [
            style.getPropertyValue(name),
            style.getPropertyPriority(name),
          ]);
        style.setProperty(name, value, "important");
      }
    }
  }

  private place(mark: Mark): Box | null {
    if (mark.element)
      return mark.element.isConnected ? spotOf(mark.element) : null;
    const box = frameOf(mark);
    return { ...box, x: box.x - scrollX, y: box.y - scrollY };
  }

  private paint() {
    if (!this.on()) return;
    this.seen = "";
    this.root.dataset.tool = this.tool;
    this.root.toggleAttribute("data-hidden", this.hidden || this.before);
    this.root.toggleAttribute("data-through", this.through);
    this.root.toggleAttribute("data-shoot", this.shooting);
    this.root.toggleAttribute("data-begun", this.marks.length > 0);
    const list = this.fresh ? [...this.marks, this.fresh] : this.marks;
    const shapes = list
      .filter((mark) => drawn.has(mark.kind) && mark.id !== this.typing?.id)
      .map((mark) => this.shape(mark));
    this.art.replaceChildren(...shapes);
    const words = this.words;
    const kept = new Map(
      [...this.pins.children].map((item) => [
        Number((item as HTMLElement).dataset.id),
        item as HTMLElement,
      ]),
    );
    list.filter(numbered).forEach((mark, index) => {
      let item = kept.get(mark.id);
      if (!item) {
        item = make("div", "pinned");
        item.dataset.id = String(mark.id);
        item.append(make("i", "around"), make("button", "pin"));
        item
          .querySelector("button")
          ?.addEventListener("click", () => this.open(mark.id));
        this.pins.append(item);
      }
      kept.delete(mark.id);
      item.dataset.kind = mark.kind;
      item.toggleAttribute("data-open", this.card?.id === mark.id);
      const pin = item.querySelector("button");
      if (!pin) return;
      pin.type = "button";
      const number = String(index + 1);
      if (pin.textContent !== number) pin.textContent = number;
      pin.setAttribute(
        "aria-label",
        `${words?.comment ?? ""} ${number}${mark.note ? `: ${clean(mark.note)}` : ""}`,
      );
    });
    for (const item of kept.values()) item.remove();
    this.settle();
  }

  private shape(mark: Mark) {
    const group = draw("g", { "data-id": mark.id });
    if (mark.kind === "text") {
      const { x, y, width, height } = textBox(mark);
      group.append(draw("rect", { x, y, width, height, class: "reach" }));
      const text = draw("text", {
        x,
        y,
        fill: mark.colour,
        "font-size": mark.size,
      });
      mark.text.split("\n").forEach((line, index) => {
        const part = draw("tspan", {
          x,
          y: y + mark.size * (0.95 + index * LINE),
        });
        part.textContent = line || " ";
        text.append(part);
      });
      group.append(text);
      return group;
    }
    const d = pathOf(mark);
    group.append(
      draw("path", { d, class: "reach", "stroke-width": mark.width + 14 }),
      draw("path", { d, class: "halo", "stroke-width": mark.width + 2.5 }),
      draw("path", { d, stroke: mark.colour, "stroke-width": mark.width }),
    );
    return group;
  }

  private settle() {
    const spots = this.marks.map((mark) => this.place(mark));
    const chosen = this.marks.findIndex((mark) => mark.id === this.chosen);
    const face = JSON.stringify([
      scrollX,
      scrollY,
      innerWidth,
      innerHeight,
      spots,
      this.chosen,
    ]);
    if (face === this.seen) return;
    this.seen = face;
    this.art.style.translate = `${-scrollX}px ${-scrollY}px`;
    this.marks.forEach((mark, index) => {
      if (!numbered(mark)) return;
      const spot = spots[index];
      const item = this.pins.querySelector<HTMLElement>(
        `[data-id="${mark.id}"]`,
      );
      if (!item) return;
      item.hidden = !spot;
      if (!spot) return;
      item.style.translate = `${spot.x}px ${spot.y}px`;
      item.style.width = `${spot.width}px`;
      item.style.height = `${spot.height}px`;
      const pin = item.querySelector<HTMLElement>(".pin");
      if (pin)
        pin.style.translate = `${Math.max(PIN + 3 - spot.x, 0)}px ${Math.max(PIN + 3 - spot.y, 0)}px`;
      if (this.card?.id === mark.id) this.beside(spot);
    });
    const box = chosen >= 0 ? spots[chosen] : null;
    this.frame.hidden = !box;
    if (box) {
      this.frame.style.translate = `${box.x - REACH}px ${box.y - REACH}px`;
      this.frame.style.width = `${box.width + REACH * 2}px`;
      this.frame.style.height = `${box.height + REACH * 2}px`;
    }
    if (this.hover) this.outline(spotOf(this.hover));
  }

  private readonly tick = () => {
    this.settle();
    this.pulse = requestAnimationFrame(this.tick);
  };

  private beside(spot: Box) {
    const view = this.card?.view;
    if (!view) return;
    const { offsetWidth: width, offsetHeight: height } = view.element;
    const right = spot.x + spot.width + 12;
    const left = spot.x - width - 12;
    if (right + width + 8 <= innerWidth) view.move(right, spot.y);
    else if (left >= 8) view.move(left, spot.y);
    else if (spot.y + spot.height + height + 20 <= innerHeight)
      view.move(spot.x + 14, spot.y + spot.height + 12);
    else view.move(spot.x + 14, spot.y - height - 12);
  }

  private under(x: number, y: number): Element | null {
    this.root.toggleAttribute("data-pierce", true);
    const found = deepest(x, y);
    this.root.toggleAttribute("data-pierce", this.through);
    return found === this.host || found === document.documentElement
      ? null
      : found;
  }

  private outline(spot: Box, label?: string) {
    this.aim.hidden = false;
    this.aim.style.translate = `${spot.x}px ${spot.y}px`;
    this.aim.style.width = `${spot.width}px`;
    this.aim.style.height = `${spot.height}px`;
    this.aim.toggleAttribute("data-low", spot.y < 26);
    const size = `${Math.round(spot.width)} × ${Math.round(spot.height)}`;
    const name =
      label ?? (this.hover ? `${titleOf(this.hover).kind}  ${size}` : size);
    if (this.tag.textContent !== name) this.tag.textContent = name;
  }

  private point(element: Element | null) {
    this.hover = element;
    if (element) this.outline(spotOf(element));
    else this.aim.hidden = true;
  }

  private readonly spot = (event: PointerEvent): Point => ({
    x: event.clientX + scrollX,
    y: event.clientY + scrollY,
  });

  private press(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    const at = this.spot(event);
    const typed = this.finishText();
    if (this.card) {
      this.close();
      if (this.tool === "pick") return;
    }
    this.glass.setPointerCapture(event.pointerId);
    const { tool } = this;
    if (tool === "pick") {
      const id = Number(
        (event.target as Element).closest<SVGGElement>("g[data-id]")?.dataset
          .id,
      );
      const mark = this.marks.find((item) => item.id === id);
      this.chosen = mark?.id ?? null;
      this.drag = mark
        ? { kind: "move", start: at, mark }
        : { kind: "pick", start: at, moved: false };
      if (mark) this.point(null);
      this.paint();
      return;
    }
    if (tool === "text") {
      if (!typed) this.type(at, null);
      return;
    }
    if (tool === "step") {
      const mark = this.add("step", [at]);
      if (this.keep(mark)) this.open(mark.id);
      return;
    }
    this.fresh = this.add(tool, [at]);
    this.drag = { kind: "new", start: at, shift: event.shiftKey };
    this.paint();
  }

  private pull(event: PointerEvent) {
    const name = (event.target as Element).className;
    const mark = this.marks.find((item) => item.id === this.chosen);
    if (event.button !== 0 || !mark) return;
    event.preventDefault();
    this.glass.setPointerCapture(event.pointerId);
    const at = this.spot(event);
    const box = frameOf(mark);
    this.drag = /^[ns][ew]$/.test(name)
      ? {
          kind: "size",
          fixed: {
            x: name.endsWith("w") ? box.x + box.width : box.x,
            y: name.startsWith("n") ? box.y + box.height : box.y,
          },
          from: at,
          mark,
        }
      : { kind: "move", start: at, mark };
  }

  private track(event: PointerEvent) {
    const at = this.spot(event);
    const { drag } = this;
    if (!drag) {
      if (this.tool !== "pick" || this.card) return;
      const now = { x: event.clientX, y: event.clientY };
      if (this.pointer?.x === now.x && this.pointer.y === now.y) return;
      this.pointer = now;
      const found = this.under(now.x, now.y);
      if (found !== this.hover) this.point(found);
      return;
    }
    if (drag.kind === "pick") {
      if (
        !drag.moved &&
        Math.hypot(at.x - drag.start.x, at.y - drag.start.y) < DRAG
      )
        return;
      drag.moved = true;
      this.hover = null;
      const box = boxOf([drag.start, at]);
      this.outline(
        { ...box, x: box.x - scrollX, y: box.y - scrollY },
        `${Math.round(box.width)} × ${Math.round(box.height)}`,
      );
      return;
    }
    if (drag.kind === "new" && this.fresh) {
      const points =
        this.fresh.kind === "pen"
          ? [
              ...this.fresh.points,
              ...(event.getCoalescedEvents?.() ?? [event]).map(this.spot),
            ]
          : [drag.start, event.shiftKey ? this.even(drag.start, at) : at];
      this.fresh = { ...this.fresh, points };
      this.paint();
      return;
    }
    if (drag.kind === "move") {
      const [x, y] = [at.x - drag.start.x, at.y - drag.start.y];
      this.change(drag.mark.id, {
        points: drag.mark.points.map((point) => ({
          x: point.x + x,
          y: point.y + y,
        })),
      });
      return;
    }
    if (drag.kind === "size") {
      const { fixed, from, mark } = drag;
      const part = (now: number, start: number, still: number) =>
        Math.abs(start - still) < 1 ? 1 : (now - still) / (start - still);
      let across = part(at.x, from.x, fixed.x);
      let down = part(at.y, from.y, fixed.y);
      if (mark.kind === "text") {
        const size = Math.max(
          10,
          Math.min(160, mark.size * Math.max(across, down, 0.05)),
        );
        across = down = size / mark.size;
        this.change(mark.id, {
          size,
          points: [this.scaled(mark.points[0], fixed, across, down)],
        });
        return;
      }
      if (event.shiftKey) across = down = Math.max(across, down);
      this.change(mark.id, {
        points: mark.points.map((point) =>
          this.scaled(point, fixed, across, down),
        ),
      });
    }
  }

  private scaled(point: Point, fixed: Point, across: number, down: number) {
    return {
      x: fixed.x + (point.x - fixed.x) * across,
      y: fixed.y + (point.y - fixed.y) * down,
    };
  }

  private even(from: Point, to: Point): Point {
    const [x, y] = [to.x - from.x, to.y - from.y];
    if (this.tool === "rect" || this.tool === "oval") {
      const side = Math.max(Math.abs(x), Math.abs(y));
      return {
        x: from.x + side * (Math.sign(x) || 1),
        y: from.y + side * (Math.sign(y) || 1),
      };
    }
    const step = Math.PI / 4;
    const turn = Math.round(Math.atan2(y, x) / step) * step;
    const length = Math.hypot(x, y);
    return {
      x: from.x + length * Math.cos(turn),
      y: from.y + length * Math.sin(turn),
    };
  }

  private release() {
    const { drag, fresh } = this;
    this.drag = null;
    this.fresh = null;
    if (!drag) return;
    if (drag.kind === "new" && fresh) {
      const box = boxOf(fresh.points);
      if (fresh.kind === "pen" || Math.hypot(box.width, box.height) > DRAG)
        this.keep(fresh);
      this.paint();
      this.commit();
      return;
    }
    if (drag.kind !== "pick") return this.commit();
    if (drag.moved) {
      const { width, height } = this.aim.getBoundingClientRect();
      const at = this.aim.style.translate.split(" ").map(Number.parseFloat);
      const start = { x: at[0] + scrollX, y: (at[1] || 0) + scrollY };
      this.point(null);
      const mark = this.add("area", [
        start,
        corner({ ...start, width, height }),
      ]);
      if (this.keep(mark)) this.open(mark.id);
      return;
    }
    const found =
      this.hover ?? this.under(drag.start.x - scrollX, drag.start.y - scrollY);
    if (found) this.select(found);
  }

  private select(element: Element) {
    this.point(null);
    const known = this.marks.find((mark) => mark.element === element);
    if (known) return this.open(known.id);
    const mark = {
      ...this.add("spot", []),
      element,
      from: stylesOf(element),
    };
    if (this.keep(mark)) this.open(mark.id);
  }

  private open(id: number) {
    this.finishText();
    this.close();
    const mark = this.marks.find((item) => item.id === id);
    const { words } = this;
    if (!mark || !words) return;
    this.chosen = null;
    this.point(null);
    const title = mark.element
      ? titleOf(mark.element)
      : { kind: mark.kind === "step" ? words.step : words.area, name: "" };
    const view = new Card(
      words,
      {
        number:
          this.marks.filter(numbered).findIndex((item) => item.id === id) + 1,
        title: title.name ? `${title.kind} · ${title.name}` : title.kind,
        note: mark.note,
        from: mark.element ? mark.from : null,
        styles: mark.styles,
        hasText: [...(mark.element?.childNodes ?? [])].some(
          (node) =>
            node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        ),
      },
      {
        note: (note) => {
          this.marks = this.marks.map((item) =>
            item.id === id ? { ...item, note } : item,
          );
        },
        style: (styles, final) => {
          this.change(id, { styles });
          if (final) this.commit();
        },
        done: () => this.close(),
        send: () => {
          this.close();
          this.tell("send");
        },
        remove: () => this.remove(id),
        dictate: () => this.tell("dictate"),
      },
      this.wide && mark.element !== null,
    );
    this.card = { id, view };
    this.root.append(view.element);
    this.paint();
    const spot = this.place(mark);
    if (spot) this.beside(spot);
    view.field.focus({ preventScroll: true });
  }

  private closeCard() {
    if (!this.card) return;
    this.wide = this.card.view.opened;
    this.card.view.element.remove();
    this.card = null;
    this.paint();
  }

  private close() {
    this.closeCard();
    this.commit();
  }

  private type(at: Point, known: Mark | null) {
    const mark = known ?? this.add("text", [at]);
    const field = make("textarea", "typed");
    field.setAttribute("aria-label", this.words?.type ?? "");
    field.placeholder = this.words?.type ?? "";
    field.value = mark.text;
    field.style.font = `600 ${mark.size}px/${LINE} system-ui, sans-serif`;
    field.style.color = mark.colour;
    field.style.translate = `${mark.points[0].x - scrollX}px ${mark.points[0].y - scrollY}px`;
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey))
        this.finishText();
    });
    field.dataset.mark = JSON.stringify(mark.points[0]);
    this.typing = { field, id: known?.id ?? null };
    this.chosen = null;
    this.root.append(field);
    this.paint();
    setTimeout(() => field.focus({ preventScroll: true }));
  }

  private retype(event: MouseEvent) {
    const id = Number(
      (event.target as Element).closest<SVGGElement>("g[data-id]")?.dataset.id,
    );
    const mark = this.marks.find((item) => item.id === id);
    if (mark?.kind === "text") this.type(mark.points[0], mark);
  }

  private finishText(): boolean {
    const { typing } = this;
    if (!typing) return false;
    this.typing = null;
    const text = typing.field.value.trim();
    const at = JSON.parse(typing.field.dataset.mark ?? "{}") as Point;
    typing.field.remove();
    if (typing.id !== null) {
      if (text) this.change(typing.id, { text });
      else this.remove(typing.id);
    } else if (text) this.keep({ ...this.add("text", [at]), text });
    this.paint();
    this.commit();
    return true;
  }

  private walk(key: string) {
    const now = this.hover ?? document.body;
    const next =
      key === "ArrowUp"
        ? now.parentElement
        : key === "ArrowDown"
          ? now.firstElementChild
          : key === "ArrowRight"
            ? now.nextElementSibling
            : now.previousElementSibling;
    if (!next || next === this.host || next === document.documentElement)
      return;
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.point(next);
  }

  private readonly key = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.isComposing) return;
    const own = event.target === this.host;
    const main = event.ctrlKey || event.metaKey;
    const busy = own && (this.card !== null || this.typing !== null);
    const take = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    if (event.key === "Escape") {
      take();
      if (this.typing) this.finishText();
      else if (this.card) this.close();
      else if (this.chosen !== null) {
        this.chosen = null;
        this.paint();
      } else this.tell("close");
      return;
    }
    if (busy) return;
    const focused = focusedElement();
    if (!own && focused && editable(focused)) return;
    if (main && event.code === "KeyZ") {
      take();
      if (event.shiftKey) this.redo();
      else this.undo();
    } else if (main && event.code === "KeyY") {
      take();
      this.redo();
    } else if (main || event.altKey) {
      return;
    } else if (event.key === " ") {
      take();
      if (this.through) return;
      this.through = true;
      this.point(null);
      this.paint();
    } else if (
      (event.key === "Delete" || event.key === "Backspace") &&
      this.chosen !== null
    ) {
      take();
      this.remove(this.chosen);
    } else if (this.tool === "pick" && event.key.startsWith("Arrow")) {
      take();
      this.walk(event.key);
    } else if (event.key === "Enter" && this.hover) {
      take();
      this.select(this.hover);
    }
  };

  private readonly lift = (event: Event) => {
    if (!this.through || (event instanceof KeyboardEvent && event.key !== " "))
      return;
    this.through = false;
    this.paint();
  };

  pack(): MarkPack {
    this.finishText();
    this.close();
    this.chosen = null;
    this.point(null);
    this.shooting = true;
    this.hidden = false;
    this.before = false;
    this.dress();
    this.paint();
    let number = 0;
    const marks = this.marks.map((mark): MarkFact => {
      if (numbered(mark)) number += 1;
      const { element } = mark;
      if (element) element.setAttribute("data-genyxo-mark", String(number));
      const box = this.place(mark) ?? { x: 0, y: 0, width: 0, height: 0 };
      return {
        number: numbered(mark) ? number : null,
        kind: mark.kind,
        note: mark.note.trim(),
        text: mark.text,
        box: {
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
        },
        element: element && {
          ...titleOf(element),
          selector: selectorOf(element),
          html: htmlOf(element),
          styles: mark.from,
        },
        changes: Object.entries(mark.styles).map(([name, to]) => ({
          name,
          from:
            mark.from[name] ??
            mark.from[
              {
                "border-color": "border-top-color",
                "border-width": "border-top-width",
                "border-style": "border-top-style",
                "border-radius": "border-top-left-radius",
                gap: "column-gap",
              }[name] ?? ""
            ] ??
            "",
          to,
        })),
      };
    });
    return {
      url: location.href,
      title: document.title,
      view: { width: innerWidth, height: innerHeight },
      marks,
      probe: probe.toString(),
    };
  }

  packed() {
    for (const { element } of this.marks)
      element?.removeAttribute("data-genyxo-mark");
  }
}
