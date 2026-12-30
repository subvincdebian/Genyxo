import { clean } from "./dom.ts";
import { sides } from "./mark-facts.ts";
import type { MarkWords, Styles } from "./mark-types.ts";

export type CardFacts = Readonly<{
  number: number;
  title: string;
  note: string;
  from: Styles | null;
  styles: Styles;
  hasText: boolean;
}>;
export type CardDeeds = Readonly<{
  note: (text: string) => void;
  style: (styles: Styles, final: boolean) => void;
  done: () => void;
  send: () => void;
  remove: () => void;
  dictate: () => void;
}>;
type Word = keyof MarkWords;

const NS = "http://www.w3.org/2000/svg";
const icons = {
  mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4",
  sliders:
    "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400ZM9 14.800a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400Z",
  trash:
    "M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7M10.500 11v5M13.500 11v5",
  check: "M5 12.500l4.500 4.500L19 7.500",
  link: "M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1",
} as const;

export function icon(name: keyof typeof icons): SVGSVGElement {
  const image = document.createElementNS(NS, "svg");
  image.setAttribute("viewBox", "0 0 24 24");
  image.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", icons[name]);
  image.append(path);
  return image;
}

export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

export function button(
  className: string,
  label: string,
  content: Node | string,
  run: () => void,
): HTMLButtonElement {
  const element = make("button", className);
  element.type = "button";
  element.title = label;
  element.setAttribute("aria-label", label);
  element.append(content);
  element.addEventListener("click", run);
  return element;
}

const paint = document.createElement("canvas").getContext("2d", {
  willReadFrequently: true,
});
function hexOf(value: string): string | null {
  if (!paint) return null;
  paint.clearRect(0, 0, 1, 1);
  paint.fillStyle = "#000";
  paint.fillStyle = value;
  paint.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = paint.getImageData(0, 0, 1, 1).data;
  return alpha === 0
    ? null
    : `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}
const count = (value: string | undefined) => {
  const found = Number.parseFloat(value ?? "");
  return Number.isFinite(found) ? found : 0;
};
const round = (value: number) => Math.round(value * 100) / 100;

const fonts = [
  "system-ui, sans-serif",
  "Georgia, serif",
  "ui-monospace, Consolas, monospace",
];
const flexy = /flex|grid/;

export class Card {
  readonly element: HTMLElement;
  readonly field: HTMLTextAreaElement;
  private readonly panel: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly words: MarkWords;
  private readonly facts: CardFacts;
  private readonly deeds: CardDeeds;
  private styles: Styles;
  private linked = true;
  private moved = { x: 0, y: 0 };
  private at = { x: 0, y: 0 };

  constructor(
    words: MarkWords,
    facts: CardFacts,
    deeds: CardDeeds,
    open: boolean,
  ) {
    this.words = words;
    this.facts = facts;
    this.deeds = deeds;
    this.styles = facts.styles;
    this.element = make("section", "card");
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-label", words.comment);
    const head = make("header");
    head.append(
      make("b", "number", String(facts.number)),
      make("span", "title", facts.title),
    );
    this.field = make("textarea");
    this.field.rows = 1;
    this.field.maxLength = 2_000;
    this.field.placeholder = words.what;
    this.field.setAttribute("aria-label", words.what);
    this.field.value = facts.note;
    this.field.addEventListener("input", () => deeds.note(this.field.value));
    this.field.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) deeds.send();
      else deeds.done();
    });
    this.panel = make("div", "styles");
    this.panel.hidden = !open;
    const foot = make("footer");
    this.toggle = button("tool", words.styles, icon("sliders"), () =>
      this.open(!this.opened),
    );
    this.toggle.setAttribute("aria-expanded", String(open));
    this.toggle.hidden = !facts.from;
    foot.append(
      button("tool", words.dictate, icon("mic"), deeds.dictate),
      this.toggle,
      button("tool", words.remove, icon("trash"), deeds.remove),
      make("i", "grow"),
      button("done", words.done, icon("check"), deeds.done),
    );
    this.element.append(head, this.field, this.panel, foot);
    this.element.addEventListener("keydown", (event) => this.round(event));
    if (facts.from && open) this.fill();
    this.grab(head);
  }

  get opened() {
    return !this.panel.hidden;
  }

  say(text: string) {
    const before = this.field.value.trimEnd();
    this.field.value = before ? `${before} ${text}` : text;
    this.deeds.note(this.field.value);
    this.field.focus({ preventScroll: true });
  }

  private open(on: boolean) {
    if (on) this.fill();
    this.panel.hidden = !on;
    this.toggle.setAttribute("aria-expanded", String(on));
    this.move(this.at.x, this.at.y);
  }

  move(x: number, y: number) {
    this.at = { x, y };
    const { offsetWidth: width, offsetHeight: height } = this.element;
    const left = Math.max(
      8,
      Math.min(innerWidth - width - 8, x + this.moved.x),
    );
    const top = Math.max(
      8,
      Math.min(innerHeight - height - 8, y + this.moved.y),
    );
    this.element.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
  }

  private round(event: KeyboardEvent) {
    if (event.key !== "Tab") return;
    const stops = [
      ...this.element.querySelectorAll<HTMLElement>(
        "textarea, input, select, button",
      ),
    ].filter(
      (stop) =>
        stop.tabIndex >= 0 &&
        !stop.matches(":disabled") &&
        stop.checkVisibility({ visibilityProperty: true }),
    );
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (event.target !== edge) return;
    event.preventDefault();
    (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
  }

  private grab(head: HTMLElement) {
    let start: { x: number; y: number } | null = null;
    head.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      head.setPointerCapture(event.pointerId);
      const box = this.element.getBoundingClientRect();
      this.moved = { x: box.left - this.at.x, y: box.top - this.at.y };
      start = {
        x: event.clientX - this.moved.x,
        y: event.clientY - this.moved.y,
      };
      this.element.toggleAttribute("data-held", true);
    });
    head.addEventListener("pointermove", (event) => {
      if (!start) return;
      this.moved = { x: event.clientX - start.x, y: event.clientY - start.y };
      this.move(this.at.x, this.at.y);
    });
    for (const kind of ["pointerup", "pointercancel"] as const)
      head.addEventListener(kind, () => {
        start = null;
        this.element.removeAttribute("data-held");
      });
  }

  private now(name: string) {
    return this.styles[name] ?? this.facts.from?.[name] ?? "";
  }

  private put(change: Styles, final: boolean) {
    const from = this.facts.from ?? {};
    this.styles = Object.fromEntries(
      Object.entries({ ...this.styles, ...change }).filter(
        ([name, value]) => value !== from[name],
      ),
    );
    this.deeds.style(this.styles, final);
  }

  private fill() {
    const { words } = this;
    const group = (name: Word, ...rows: readonly (HTMLElement | null)[]) => {
      const box = make("fieldset");
      box.append(make("legend", "", words[name]));
      box.append(...rows.filter((row) => row !== null));
      return box;
    };
    const flex = flexy.test(this.now("display"));
    const layout = (): HTMLElement => {
      const direction = flexy.test(this.now("display"))
        ? this.now("flex-direction").startsWith("column")
          ? "column"
          : "row"
        : "";
      return this.choice(
        "direction",
        [
          ...(flex ? [] : [["", words.none] as const]),
          ["row", words.row],
          ["column", words.column],
        ],
        direction,
        (value) => {
          this.put(
            value
              ? {
                  ...(flexy.test(this.facts.from?.display ?? "")
                    ? {}
                    : { display: "flex" }),
                  "flex-direction": value,
                }
              : {
                  display: this.facts.from?.display ?? "",
                  "flex-direction": this.facts.from?.["flex-direction"] ?? "",
                },
            true,
          );
          this.fill();
        },
      );
    };
    this.panel.replaceChildren(
      ...(this.facts.hasText
        ? [
            group(
              "text",
              this.colour("colour", "color"),
              this.numbers(
                this.number("fontSize", ["font-size"]),
                this.number("weight", ["font-weight"], {
                  unit: "",
                  step: 100,
                  max: 900,
                  min: 100,
                }),
              ),
              this.choice(
                "font",
                [
                  [
                    this.facts.from?.["font-family"] ?? "",
                    clean(
                      (this.facts.from?.["font-family"] ?? "")
                        .split(",")[0]
                        .replace(/["']/g, ""),
                      24,
                    ),
                  ],
                  ...fonts.map(
                    (font) => [font, font.split(",")[0]] as [string, string],
                  ),
                ],
                this.now("font-family"),
                (value) => this.put({ "font-family": value }, true),
              ),
              this.choice(
                "align",
                [
                  ["start", words.start],
                  ["center", words.center],
                  ["end", words.end],
                  ["justify", words.justify],
                ],
                this.now("text-align").replace(/^-webkit-/, ""),
                (value) => this.put({ "text-align": value }, true),
              ),
            ),
          ]
        : []),
      group(
        "fill",
        this.colour("background", "background-color"),
        this.numbers(
          this.number("opacity", ["opacity"], {
            unit: "",
            step: 5,
            max: 100,
            scale: 100,
          }),
        ),
      ),
      group(
        "border",
        this.colour("colour", "border-top-color", "border-color"),
        this.numbers(
          this.number("thickness", ["border-top-width"], {
            as: (value) => ({
              "border-width": value,
              ...(this.facts.from?.["border-top-style"] === "none"
                ? { "border-style": "solid" }
                : {}),
            }),
            read: "border-width",
          }),
          this.number("radius", ["border-top-left-radius"], {
            as: (value) => ({ "border-radius": value }),
            read: "border-radius",
          }),
        ),
      ),
      group("size", this.sizes()),
      group("padding", this.around("padding")),
      group("margin", this.around("margin")),
      group(
        "layout",
        layout(),
        ...(flexy.test(this.now("display"))
          ? [
              this.choice(
                "distribution",
                [
                  ["normal", words.none],
                  ["flex-start", words.start],
                  ["center", words.center],
                  ["flex-end", words.end],
                  ["space-between", words.between],
                ],
                this.now("justify-content"),
                (value) => this.put({ "justify-content": value }, true),
              ),
              this.choice(
                "alignment",
                [
                  ["normal", words.none],
                  ["flex-start", words.start],
                  ["center", words.center],
                  ["flex-end", words.end],
                  ["stretch", words.stretch],
                ],
                this.now("align-items"),
                (value) => this.put({ "align-items": value }, true),
              ),
              this.numbers(
                this.number("gap", ["column-gap"], {
                  as: (value) => ({ gap: value }),
                  read: "gap",
                }),
              ),
            ]
          : []),
      ),
    );
  }

  private row(name: Word, ...content: readonly HTMLElement[]) {
    const row = make("label", "row");
    row.append(make("span", "", this.words[name]), ...content);
    return row;
  }

  private numbers(...fields: readonly HTMLElement[]) {
    const row = make("div", "numbers");
    row.append(...fields);
    return row;
  }

  private colour(name: Word, read: string, write = read) {
    const input = make("input");
    input.type = "color";
    const now = hexOf(this.styles[write] ?? this.now(read));
    input.value = now ?? "#ffffff";
    const text = make("output", "", now ?? this.words.none);
    const put = (final: boolean) => {
      text.textContent = input.value;
      const from = hexOf(this.facts.from?.[read] ?? "");
      if (final && input.value === from && !this.styles[write]) return;
      this.put({ [write]: input.value }, final);
    };
    input.addEventListener("input", () => put(false));
    input.addEventListener("change", () => put(true));
    return this.row(name, input, text);
  }

  private choice(
    name: Word,
    options: readonly (readonly [string, string])[],
    now: string,
    pick: (value: string) => void,
  ) {
    const select = make("select");
    const known = options.some(([value]) => value === now);
    for (const [value, label] of known
      ? options
      : [[now, now || this.words.none] as const, ...options]) {
      const option = make("option", "", label);
      option.value = value;
      select.append(option);
    }
    select.value = now;
    select.addEventListener("change", () => pick(select.value));
    return this.row(name, select);
  }

  private number(
    name: Word,
    read: readonly string[],
    {
      unit = "px",
      step = 1,
      min = 0,
      max = 9_999,
      scale = 1,
      read: own,
      as,
      also,
    }: {
      unit?: string;
      step?: number;
      min?: number;
      max?: number;
      scale?: number;
      read?: string;
      as?: (value: string) => Styles;
      also?: (value: number) => Styles;
    } = {},
  ) {
    const label = make("label", "count");
    const handle = make("span", "", this.words[name]);
    const input = make("input");
    input.inputMode = "decimal";
    input.setAttribute("role", "spinbutton");
    input.setAttribute("aria-label", this.words[name]);
    const show = (value: number) => {
      input.value = String(round(value));
      input.setAttribute("aria-valuenow", input.value);
    };
    show(count((own && this.styles[own]) || this.now(read[0])) * scale);
    const put = (value: number, final: boolean) => {
      const fit = Math.max(min, Math.min(max, value));
      show(fit);
      const text = `${round(fit / scale)}${unit}`;
      this.put(
        {
          ...(as?.(text) ??
            Object.fromEntries(read.map((item) => [item, text]))),
          ...also?.(fit),
        },
        final,
      );
    };
    input.addEventListener("focus", () => input.select());
    input.addEventListener("change", () => put(count(input.value), true));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        put(count(input.value), true);
        input.select();
      }
      const way =
        event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
      if (!way) return;
      event.preventDefault();
      put(count(input.value) + way * step * (event.shiftKey ? 10 : 1), true);
    });
    let start: { x: number; value: number } | null = null;
    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      start = { x: event.clientX, value: count(input.value) };
    });
    handle.addEventListener("pointermove", (event) => {
      if (!start) return;
      const way = Math.round((event.clientX - start.x) / 3);
      if (way) put(start.value + way * step, false);
    });
    for (const kind of ["pointerup", "pointercancel"] as const)
      handle.addEventListener(kind, () => {
        if (!start) return;
        const changed = count(input.value) !== start.value;
        start = null;
        if (changed) put(count(input.value), true);
        else input.focus();
      });
    label.append(handle, input);
    return label;
  }

  private sizes() {
    const ratio =
      count(this.now("width")) / Math.max(1, count(this.now("height")));
    const pair = (other: "width" | "height", value: number): Styles => {
      if (!this.linked) return {};
      const next = other === "height" ? value / ratio : value * ratio;
      const field = row.querySelector<HTMLInputElement>(
        `[data-side="${other}"] input`,
      );
      if (field) field.value = String(round(next));
      return { [other]: `${round(next)}px` };
    };
    const wide = this.number("width", ["width"], {
      also: (value) => pair("height", value),
    });
    const tall = this.number("height", ["height"], {
      also: (value) => pair("width", value),
    });
    wide.dataset.side = "width";
    tall.dataset.side = "height";
    const link = button("tool link", this.words.linked, icon("link"), () => {
      this.linked = !this.linked;
      link.setAttribute("aria-pressed", String(this.linked));
    });
    link.setAttribute("aria-pressed", String(this.linked));
    const row = this.numbers(wide, link, tall);
    return row;
  }

  private around(name: "padding" | "margin") {
    const row = this.numbers(
      ...sides.map((side) =>
        this.number(side, [`${name}-${side}`], {
          min: name === "margin" ? -999 : 0,
        }),
      ),
    );
    row.classList.add("is-four");
    return row;
  }
}
