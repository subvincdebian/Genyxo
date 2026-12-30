import {
  areaOf,
  clean,
  deepest,
  editable,
  focusedElement,
  hintOf,
  innerPage,
  inputOf,
  isSecret,
  kindOf,
  nameOf,
  off,
  scroller,
  seeks,
  selectOf,
  spotOf,
  within,
} from "./dom.ts";
import { itemAt, look } from "./look.ts";
import type { MarkCall } from "./mark-types.ts";
import { Marks } from "./marks.ts";
import { Overlay, type Shown } from "./overlay.ts";

type Aim = Readonly<{
  item?: number | null;
  x?: number | null;
  y?: number | null;
  note?: string;
}>;
type Wish = "stop" | "take" | "go";

const OWN = 700;
const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const frame = () =>
  Promise.race([
    new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    pause(90),
  ]);

const wishes: Wish[] = [];
let listener: (() => void) | null = null;
function wish(value: Wish) {
  if (!wishes.includes(value)) wishes.push(value);
  listener?.();
}

const overlay = new Overlay(wish);
const marks = new Marks();
let quietUntil = 0;
let target: Element | null = null;
let point = { x: 0, y: 0 };
const quiet = (ms = OWN) => {
  quietUntil = performance.now() + ms;
};

function person(event: Event) {
  if (
    event.isTrusted &&
    overlay.active() &&
    event.target !== overlay.host &&
    performance.now() > quietUntil
  )
    wish("take");
}
for (const kind of ["pointerdown", "keydown"])
  window.addEventListener(kind, person, { capture: true, passive: true });

function facts(element: Element) {
  const form = (element as HTMLInputElement).form;
  return {
    found: true,
    x: 0,
    y: 0,
    kind: kindOf(element) ?? "clickable",
    name: nameOf(element, 160),
    hint: hintOf(element),
    href: (element.closest("a[href]") as HTMLAnchorElement | null)?.href ?? "",
    covered: "",
    secret: isSecret(element),
    editable: editable(element),
    lines:
      areaOf(element) !== null ||
      (element as HTMLElement).isContentEditable === true,
    seeks: seeks(element) || form?.method === "dialog",
    disabled: off(element),
  };
}
const lost = {
  found: false,
  x: 0,
  y: 0,
  kind: "",
  name: "",
  hint: "",
  href: "",
  covered: "",
  secret: false,
  editable: false,
  lines: false,
  seeks: false,
  disabled: false,
};

async function bring(element: Element) {
  const outside = () => {
    const { x, y, width, height } = spotOf(element);
    return (
      y < 56 ||
      y + Math.min(height, innerHeight * 0.5) > innerHeight - 76 ||
      x < 0 ||
      x + Math.min(width, innerWidth * 0.5) > innerWidth
    );
  };
  if (!outside()) return;
  element.scrollIntoView({
    block: "center",
    inline: "nearest",
    behavior: document.hidden ? "instant" : "smooth",
  });
  let before = NaN;
  for (let turn = 0; turn < 45; turn += 1) {
    await frame();
    const { y } = spotOf(element);
    if (y === before && turn > 3) break;
    before = y;
  }
}

function openPoint(element: Element) {
  const box = spotOf(element);
  const left = Math.max(box.x, 0);
  const top = Math.max(box.y, 0);
  const right = Math.min(box.x + box.width, innerWidth);
  const bottom = Math.min(box.y + box.height, innerHeight);
  const [width, height] = [right - left, bottom - top];
  let cover = "";
  for (const [across, down] of [
    [0.5, 0.5],
    [0.25, 0.5],
    [0.75, 0.5],
    [0.5, 0.25],
    [0.5, 0.75],
    [0.1, 0.5],
  ]) {
    const x = left + width * across;
    const y = top + height * down;
    const top_ = deepest(x, y);
    if (!top_ || top_ === overlay.host) continue;
    const label = (element as HTMLInputElement).labels;
    if (
      within(top_, element) ||
      within(element, top_) ||
      [...(label ?? [])].some((item) => within(top_, item))
    )
      return { x, y, cover: "" };
    cover ||= `${kindOf(top_) ?? top_.tagName.toLowerCase()} ${JSON.stringify(clean(nameOf(top_), 60))}`;
  }
  return { x: left + width / 2, y: top + height / 2, cover };
}

function set(element: Element, value: string) {
  const kind =
    areaOf(element) !== null
      ? HTMLTextAreaElement
      : selectOf(element)
        ? HTMLSelectElement
        : HTMLInputElement;
  Object.getOwnPropertyDescriptor(kind.prototype, "value")?.set?.call(
    element,
    value,
  );
  element.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

const agent = {
  look: ({ from }: { from: number }) => look(from, overlay.host),

  show: (next: Shown) => {
    if (!overlay.shown()) wishes.length = 0;
    overlay.show(next);
  },

  veil: async (on: boolean) => {
    overlay.veil(on);
    await frame();
    await frame();
  },

  hear: async (): Promise<Wish | null> => {
    if (!wishes.length)
      await Promise.race([
        new Promise<void>((resolve) => {
          listener = resolve;
        }),
        pause(4_000),
      ]);
    listener = null;
    return wishes.shift() ?? null;
  },

  aim: async ({ item, x, y, note = "" }: Aim) => {
    const element =
      typeof item === "number"
        ? itemAt(item)
        : deepest(
            ((x ?? 0) / 1_000) * innerWidth,
            ((y ?? 0) / 1_000) * innerHeight,
          );
    if (!element) return lost;
    let place;
    if (typeof item === "number") {
      await bring(element);
      place = openPoint(element);
    } else
      place = {
        x: ((x ?? 0) / 1_000) * innerWidth,
        y: ((y ?? 0) / 1_000) * innerHeight,
        cover: "",
      };
    const real =
      typeof item === "number"
        ? element
        : (element.closest(
            "a[href], button, input, select, textarea, [role]",
          ) ?? element);
    target = element;
    point = { x: place.x, y: place.y };
    const spot = spotOf(real);
    await overlay.travel(
      point,
      spot.width * spot.height > innerWidth * innerHeight * 0.6 ? null : spot,
      note,
    );
    return { ...facts(real), x: point.x, y: point.y, covered: place.cover };
  },

  tap: async ({ real, double }: { real: boolean; double: boolean }) => {
    quiet();
    await overlay.press(double);
    quiet();
    if (real || !target) return;
    const start = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: point.x,
      clientY: point.y,
      button: 0,
      view: window,
    };
    const element = deepest(point.x, point.y) ?? target;
    for (let count = double ? 2 : 1; count > 0; count -= 1) {
      element.dispatchEvent(new PointerEvent("pointerdown", start));
      element.dispatchEvent(new MouseEvent("mousedown", start));
      (target as HTMLElement).focus?.({ preventScroll: true });
      element.dispatchEvent(new PointerEvent("pointerup", start));
      element.dispatchEvent(new MouseEvent("mouseup", start));
      (within(element, target)
        ? (element as HTMLElement)
        : target
      ).dispatchEvent(new MouseEvent("click", start));
    }
    if (double) element.dispatchEvent(new MouseEvent("dblclick", start));
  },

  ready: ({
    item,
    add,
    clear,
  }: {
    item: number;
    add: boolean;
    clear: boolean;
  }) => {
    quiet(6_000);
    const element = itemAt(item);
    if (!element) return false;
    const inside = () => {
      const now = focusedElement();
      return now !== null && (within(now, element) || within(element, now));
    };
    if (!inside()) (element as HTMLElement).focus({ preventScroll: true });
    if (!inside()) return false;
    const now = focusedElement() ?? element;
    const field = inputOf(now) ?? areaOf(now);
    if (field) {
      try {
        if (add)
          field.setSelectionRange(field.value.length, field.value.length);
        else field.select();
      } catch {
        field.select();
      }
    } else {
      const page = now.ownerDocument;
      const range = page.createRange();
      range.selectNodeContents(now);
      if (add) range.collapse(false);
      const chosen = page.defaultView?.getSelection();
      chosen?.removeAllRanges();
      chosen?.addRange(range);
    }
    if (clear && !add) now.ownerDocument.execCommand("delete");
    return true;
  },

  insert: ({ item, text }: { item: number; text: string }) => {
    quiet(2_000);
    const element = focusedElement() ?? itemAt(item);
    if (!element) return false;
    if (["date", "time", "color"].includes(kindOf(element) ?? ""))
      set(element, text);
    else if (!element.ownerDocument.execCommand("insertText", false, text)) {
      const field = inputOf(element) ?? areaOf(element);
      if (field) set(field, field.value + text);
    }
    return true;
  },

  select: async ({ item, option }: { item: number; option: string }) => {
    const element = itemAt(item);
    const select = element && selectOf(element);
    if (!select) return null;
    const wanted = clean(option).toLowerCase();
    const list = [...select.options];
    const found =
      list.find((entry) => clean(entry.text).toLowerCase() === wanted) ??
      list.find((entry) => entry.value.toLowerCase() === wanted) ??
      list.find((entry) => clean(entry.text).toLowerCase().includes(wanted));
    if (!found || found.disabled) return null;
    await overlay.press(false);
    set(select, found.value);
    return clean(found.text);
  },

  focused: () => {
    const element = focusedElement();
    return element && element !== document.body ? facts(element) : lost;
  },

  key: ({
    real,
    key,
    shift,
  }: {
    real: boolean;
    key: string;
    shift: boolean;
  }) => {
    quiet();
    if (real) return;
    const element = focusedElement() ?? document.body;
    const start = {
      key,
      code: key === " " ? "Space" : key,
      shiftKey: shift,
      bubbles: true,
      cancelable: true,
      composed: true,
    };
    const go = element.dispatchEvent(new KeyboardEvent("keydown", start));
    const field = inputOf(element);
    if (go && key === "Enter") {
      if (field?.form) field.form.requestSubmit();
      else if (areaOf(element))
        element.ownerDocument.execCommand("insertText", false, "\n");
      else if (!field) (element as HTMLElement).click();
    }
    if (go && (key === "PageDown" || key === "PageUp"))
      scrollBy({ top: innerHeight * (key === "PageDown" ? 0.85 : -0.85) });
    element.dispatchEvent(new KeyboardEvent("keyup", start));
  },

  scroll: async ({
    item,
    way,
    note,
  }: {
    item?: number | null;
    way: "up" | "down" | "top" | "bottom";
    note: string;
  }) => {
    const element = typeof item === "number" ? itemAt(item) : null;
    const main = document.scrollingElement as HTMLElement | null;
    const inner = scroller(
      element ?? deepest(innerWidth / 2, innerHeight / 2) ?? document.body,
    );
    const box =
      element || !main || main.scrollHeight <= innerHeight + 8
        ? (inner ?? main)
        : main;
    if (!box) return false;
    const height = box === main ? innerHeight : box.clientHeight;
    const spot = box === main ? null : spotOf(box);
    await overlay.travel(
      spot
        ? { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }
        : { x: innerWidth * 0.62, y: innerHeight * 0.5 },
      null,
      note,
    );
    const before = box.scrollTop;
    const top = {
      up: before - height * 0.82,
      down: before + height * 0.82,
      top: 0,
      bottom: box.scrollHeight,
    }[way];
    box.scrollTo({ top, behavior: document.hidden ? "instant" : "smooth" });
    let last = NaN;
    for (let turn = 0; turn < 60; turn += 1) {
      await frame();
      if (box.scrollTop === last && turn > 4) break;
      last = box.scrollTop;
    }
    return Math.abs(box.scrollTop - before) > 2;
  },

  wait: async ({ text }: { text: string }) => {
    if (!text) {
      await pause(1_500);
      return true;
    }
    const wanted = text.toLowerCase();
    const has = (page: Document): boolean =>
      page.body.innerText.toLowerCase().includes(wanted) ||
      [...page.querySelectorAll("iframe")].some((item) => {
        const inner = innerPage(item);
        return inner !== null && has(inner);
      });
    for (let turn = 0; turn < 32; turn += 1) {
      if (document.body && has(document)) return true;
      await pause(250);
    }
    return false;
  },

  settle: async () => {
    overlay.follow(target?.isConnected ? spotOf(target) : null);
    const until = performance.now() + 7_000;
    while (document.readyState === "loading" && performance.now() < until)
      await pause(100);
    let changed = performance.now();
    const watch = new MutationObserver((records) => {
      if (records.some((record) => record.target !== overlay.host))
        changed = performance.now();
    });
    watch.observe(document.documentElement, { childList: true, subtree: true });
    const end = Math.min(until, performance.now() + 2_200);
    while (performance.now() < end && performance.now() - changed < 320)
      await pause(60);
    watch.disconnect();
    return true;
  },

  mark: async (call: MarkCall) => {
    switch (call.do) {
      case "on":
        marks.start(call.words, call.calm);
        break;
      case "off":
        marks.stop();
        break;
      case "tool":
        marks.use(call.tool);
        break;
      case "ink":
        marks.dye(call.colour, call.width);
        break;
      case "hide":
        marks.hide(call.on);
        break;
      case "before":
        marks.show(call.on);
        break;
      case "say":
        marks.say(call.text);
        break;
      case "undo":
        marks.undo();
        break;
      case "redo":
        marks.redo();
        break;
      case "clear":
        marks.clear();
        break;
      case "wait":
        return marks.wait(call.since, 4_000);
      case "pack": {
        const pack = marks.pack();
        await frame();
        await frame();
        return pack;
      }
      case "packed":
        marks.packed();
        break;
      default:
        call satisfies never;
    }
    return null;
  },

  find: ({ text, back }: { text: string; back: boolean }) => {
    const search = (
      window as Window & {
        find?: (
          text: string,
          exact: boolean,
          back: boolean,
          around: boolean,
        ) => boolean;
      }
    ).find;
    if (!text) {
      getSelection()?.removeAllRanges();
      return true;
    }
    return search?.call(window, text, false, back, true) ?? false;
  },
};

export type PageAgent = typeof agent;
Object.defineProperty(globalThis, "genyxoPage", { value: agent });
