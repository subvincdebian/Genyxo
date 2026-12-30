import {
  clean,
  innerPage,
  kindOf,
  nameOf,
  off,
  pointed,
  valueOf,
  visible,
} from "./dom.ts";

const PAGE = 13_000;
const NODES = 9_000;
const skipped = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "HEAD",
  "LINK",
  "META",
]);
const numbers = new WeakMap<Element, number>();
const items = new Map<number, WeakRef<Element>>();
let last = 0;

export function numberOf(element: Element): number {
  const known = numbers.get(element);
  if (known) return known;
  last += 1;
  numbers.set(element, last);
  items.set(last, new WeakRef(element));
  return last;
}
export function itemAt(number: number): Element | null {
  const found = items.get(number)?.deref();
  return found?.isConnected ? found : null;
}

function describe(element: Element, kind: string): string {
  const name = nameOf(element);
  const value = valueOf(element);
  const notes = [
    element.getAttribute("aria-expanded") === "true" && "open",
    element.getAttribute("aria-selected") === "true" && "selected",
    element.getAttribute("aria-checked") === "true" && "on",
    element.getAttribute("aria-current") &&
      element.getAttribute("aria-current") !== "false" &&
      "current",
    element.matches(":required") && "required",
    off(element) && "disabled",
  ].filter(Boolean);
  return `[${numberOf(element)}] ${kind} ${JSON.stringify(name)}${value ? ` = ${JSON.stringify(value)}` : ""}${notes.length ? ` (${notes.join(", ")})` : ""}`;
}

function read(root: Element, own: Element | null): readonly string[] {
  const lines: string[] = [];
  let line = "";
  let left = NODES;
  const flush = () => {
    const text = line.replace(/\s+/g, " ").trim();
    if (text && text !== lines.at(-1)) lines.push(text);
    line = "";
  };
  const walk = (node: Node): void => {
    if ((left -= 1) < 0) return;
    if (node.nodeType === Node.TEXT_NODE) {
      line += node.nodeValue ?? "";
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    const { tagName } = element;
    if (skipped.has(tagName) || element === own) return;
    const style = getComputedStyle(element);
    if (style.display === "none") return;
    if (style.display !== "contents" && !visible(element)) {
      if (style.visibility === "visible") return;
      for (const child of element.children) walk(child);
      return;
    }
    const block = !style.display.startsWith("inline");
    const kind = kindOf(element);
    if (kind) {
      if (block) flush();
      line += ` ${describe(element, kind)} `;
      if (block) flush();
      if (kind === "combobox" || kind === "textbox") return;
      if (element.querySelector("a[href], button, input, select, textarea"))
        for (const child of element.children) walk(child);
      return;
    }
    if (tagName === "IMG" || (tagName === "svg" && element.ariaLabel)) {
      const name = clean(element.getAttribute("alt") ?? element.ariaLabel);
      if (name) line += ` (image: ${name}) `;
      return;
    }
    if (tagName === "svg") return;
    if (tagName === "CANVAS" || tagName === "VIDEO") {
      line += ` (${tagName.toLowerCase()}) `;
      return;
    }
    const inner = innerPage(element);
    if (inner) {
      flush();
      walk(inner.body);
      flush();
      return;
    }
    if (tagName === "IFRAME") {
      const { src } = element as HTMLIFrameElement;
      if (URL.canParse(src))
        line += ` (embedded page from ${new URL(src).host}, use a picture) `;
      return;
    }
    if (block) flush();
    const loose =
      pointed(element) &&
      !element.querySelector(
        "a[href], button, input, select, textarea, [role=button], [role=link]",
      );
    if (loose) {
      line += ` ${describe(element, "clickable")} `;
      if (block) flush();
      return;
    }
    if (/^H[1-6]$/.test(tagName)) line += `${"#".repeat(+tagName[1])} `;
    if (tagName === "LI") line += "- ";
    if (tagName === "TD" || tagName === "TH") line += " | ";
    const children: Iterable<Node> = element.shadowRoot
      ? element.shadowRoot.childNodes
      : tagName === "SLOT"
        ? (element as HTMLSlotElement).assignedNodes({ flatten: true })
        : element.childNodes;
    for (const child of children) walk(child);
    if (block) flush();
  };
  walk(root);
  flush();
  return lines;
}

const modal = () =>
  [
    ...document.querySelectorAll(
      "dialog:modal, [aria-modal=true], [role=dialog]",
    ),
  ]
    .filter((item) => {
      const { width, height } = item.getBoundingClientRect();
      return (
        width * height > 10_000 &&
        visible(item) &&
        (item.matches(":modal, [aria-modal=true]") ||
          width * height > innerWidth * innerHeight * 0.3)
      );
    })
    .at(-1) ?? null;

export function look(from: number, own: Element | null) {
  const front = modal();
  const lines = document.body ? read(front ?? document.body, own) : [];
  const text = lines.join("\n");
  const pages = Math.max(1, Math.ceil(text.length / PAGE));
  const page = Math.min(Math.max(1, from), pages);
  const scroller = document.scrollingElement;
  return {
    url: location.href,
    title: document.title,
    text: text.slice((page - 1) * PAGE, page * PAGE),
    page,
    pages,
    dialog: front !== null,
    drawn:
      text.length < 200 || document.querySelector("canvas, embed") !== null,
    top: Math.round(scroller?.scrollTop ?? 0),
    height: Math.round(scroller?.scrollHeight ?? 0),
    view: innerHeight,
  };
}
