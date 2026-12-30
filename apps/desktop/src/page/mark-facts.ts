import { clean, kindOf, nameOf } from "./dom.ts";
import type { Styles } from "./mark-types.ts";

const HTML = 1_500;
const DEPTH = 6;
export const sides = ["top", "right", "bottom", "left"] as const;
export const styleNames = [
  "color",
  "font-size",
  "font-weight",
  "font-family",
  "text-align",
  "background-color",
  "opacity",
  "border-top-color",
  "border-top-width",
  "border-top-style",
  "border-top-left-radius",
  "width",
  "height",
  ...sides.map((side) => `padding-${side}`),
  ...sides.map((side) => `margin-${side}`),
  "display",
  "flex-direction",
  "justify-content",
  "align-items",
  "column-gap",
  "row-gap",
] as const;

export function stylesOf(element: Element): Styles {
  const computed = getComputedStyle(element);
  return Object.fromEntries(
    styleNames.map((name) => [name, computed.getPropertyValue(name)]),
  );
}

function stepOf(element: Element): string {
  const tag = CSS.escape(element.localName);
  const classes = [...element.classList]
    .filter((name) => /^[a-z][\w-]{1,30}$/i.test(name))
    .slice(0, 2)
    .map((name) => `.${CSS.escape(name)}`)
    .join("");
  const twins = [...(element.parentElement?.children ?? [])].filter(
    (item) => item.localName === element.localName,
  );
  return twins.length > 1
    ? `${tag}${classes}:nth-of-type(${twins.indexOf(element) + 1})`
    : tag + classes;
}

export function selectorOf(element: Element): string {
  const root = element.getRootNode() as Document | ShadowRoot;
  const only = (selector: string) =>
    root.querySelectorAll(selector).length === 1;
  const steps: string[] = [];
  for (
    let node: Element | null = element;
    node && steps.length < DEPTH;
    node = node.parentElement
  ) {
    if (node.id && !/\d{4,}|^:|^radix/.test(node.id)) {
      const own = `#${CSS.escape(node.id)}`;
      if (only(own)) return [own, ...steps].join(" > ");
    }
    steps.unshift(stepOf(node));
    if (only(steps.join(" > "))) break;
  }
  return steps.join(" > ");
}

export function htmlOf(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const item of [copy, ...copy.querySelectorAll("*")]) {
    if (/^(?:script|style|noscript|iframe)$/i.test(item.localName)) {
      item.remove();
      continue;
    }
    if (/^(?:input|textarea|select|option)$/i.test(item.localName)) {
      item.removeAttribute("value");
      if (item.localName === "textarea") item.textContent = "";
    }
    for (const name of item.getAttributeNames())
      if (
        name === "data-genyxo-mark" ||
        /token|nonce|secret|csrf/i.test(name) ||
        (item.getAttribute(name) ?? "").length > 200
      )
        item.removeAttribute(name);
  }
  return clean(copy.outerHTML, HTML);
}

export const titleOf = (element: Element) => ({
  kind: kindOf(element) ?? element.localName,
  name: nameOf(element, 80),
});

export function probe(): string {
  type Fiber = {
    type?: unknown;
    return?: Fiber | null;
    _debugSource?: { fileName?: string; lineNumber?: number } | null;
  };
  const nameIt = (type: unknown): string => {
    if (typeof type === "function") {
      const own = type as { displayName?: unknown; name: string };
      return typeof own.displayName === "string" ? own.displayName : own.name;
    }
    if (type && typeof type === "object") {
      const own = type as { displayName?: unknown; render?: unknown };
      return typeof own.displayName === "string"
        ? own.displayName
        : nameIt(own.render);
    }
    return "";
  };
  const found: Record<string, string[]> = {};
  try {
    for (const element of document.querySelectorAll("[data-genyxo-mark]")) {
      const names: string[] = [];
      const bag = element as unknown as Record<string, unknown>;
      const key = Object.keys(element).find((name) =>
        /^__react(?:Fiber|InternalInstance)\$/.test(name),
      );
      let fiber = (key ? bag[key] : null) as Fiber | null | undefined;
      for (let turn = 0; fiber && turn < 60 && names.length < 4; turn += 1) {
        const name = nameIt(fiber.type);
        const source = fiber._debugSource;
        if (name.length > 2 && !names.some((item) => item.startsWith(name)))
          names.push(
            source?.fileName
              ? `${name} (${source.fileName.split(/[\\/]/).slice(-3).join("/")}:${source.lineNumber ?? 0})`
              : name,
          );
        fiber = fiber.return;
      }
      type Part = {
        type?: { name?: string; __name?: string; __file?: string };
        parent?: Part | null;
      };
      let part = bag.__vueParentComponent as Part | null | undefined;
      for (let turn = 0; part && turn < 20 && names.length < 4; turn += 1) {
        const name = part.type?.name ?? part.type?.__name;
        if (name) names.push(name);
        part = part.parent;
      }
      found[element.getAttribute("data-genyxo-mark") ?? ""] = names.map(
        (name) => String(name).slice(0, 160),
      );
    }
  } catch {
    return "{}";
  }
  return JSON.stringify(found);
}
