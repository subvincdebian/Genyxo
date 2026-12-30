export type Spot = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

const natural: Readonly<Record<string, string>> = {
  A: "link",
  BUTTON: "button",
  SELECT: "combobox",
  TEXTAREA: "textbox",
  SUMMARY: "summary",
};
const inputs: Readonly<Record<string, string>> = {
  button: "button",
  submit: "button",
  reset: "button",
  image: "button",
  checkbox: "checkbox",
  radio: "radio",
  range: "slider",
  file: "file",
  color: "color",
  date: "date",
  "datetime-local": "date",
  month: "date",
  week: "date",
  time: "time",
  search: "searchbox",
};
const roles = new Set([
  "button",
  "link",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "checkbox",
  "radio",
  "switch",
  "option",
  "combobox",
  "textbox",
  "searchbox",
  "slider",
  "spinbutton",
  "treeitem",
  "gridcell",
]);
const typed = new Set(["textbox", "searchbox", "date", "time", "color"]);
const LONG = 100;

export const clean = (value: string | null | undefined, limit = LONG) => {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
};

export const frameOf = (node: Node): Element | null => {
  try {
    return node.ownerDocument?.defaultView?.frameElement ?? null;
  } catch {
    return null;
  }
};
const isElement = (value: unknown): value is Element =>
  typeof value === "object" &&
  value !== null &&
  (value as Node).nodeType === Node.ELEMENT_NODE;
export const inputOf = (element: Element) =>
  element.tagName === "INPUT" ? (element as HTMLInputElement) : null;
export const areaOf = (element: Element) =>
  element.tagName === "TEXTAREA" ? (element as HTMLTextAreaElement) : null;
export const selectOf = (element: Element) =>
  element.tagName === "SELECT" ? (element as HTMLSelectElement) : null;
const isRich = (element: Element) =>
  (element as HTMLElement).isContentEditable === true;

export function visible(element: Element): boolean {
  if (!element.checkVisibility({ visibilityProperty: true })) return false;
  if (element.closest("[aria-hidden=true], [inert]")) return false;
  const { width, height } = element.getBoundingClientRect();
  return (width > 1 && height > 1) || element.childElementCount > 0;
}

export function kindOf(element: Element): string | null {
  const role = element.getAttribute("role")?.split(" ")[0] ?? "";
  const input = inputOf(element);
  if (input) {
    if (input.type === "hidden") return null;
    return inputs[input.type] ?? (roles.has(role) ? role : "textbox");
  }
  if (roles.has(role)) return role;
  if (element.tagName === "A")
    return element.hasAttribute("href") ? "link" : null;
  if (natural[element.tagName]) return natural[element.tagName];
  if (
    isRich(element) &&
    !(element.parentElement && isRich(element.parentElement))
  )
    return "textbox";
  return null;
}

export function pointed(element: Element): boolean {
  if (
    element.hasAttribute("onclick") ||
    (element.getAttribute("tabindex") ?? "-1") >= "0"
  )
    return true;
  const { parentElement } = element;
  return (
    getComputedStyle(element).cursor === "pointer" &&
    (!parentElement || getComputedStyle(parentElement).cursor !== "pointer")
  );
}

function labelled(element: Element): string {
  const root = element.getRootNode() as Document | ShadowRoot;
  const ids = element.getAttribute("aria-labelledby");
  if (ids)
    return ids
      .split(/\s+/)
      .map((id) => root.getElementById?.(id)?.textContent ?? "")
      .join(" ");
  return "";
}

export function nameOf(element: Element, limit = LONG): string {
  const input = inputOf(element);
  const labels = (element as HTMLInputElement).labels;
  const options = [
    labelled(element),
    element.getAttribute("aria-label"),
    labels?.length
      ? [...labels].map((label) => label.innerText).join(" ")
      : null,
    input && ["submit", "button", "reset"].includes(input.type)
      ? input.value || input.type
      : null,
    input || selectOf(element) || areaOf(element) || isRich(element)
      ? null
      : (element as HTMLElement).innerText,
    element.getAttribute("title"),
    element.getAttribute("alt"),
    element.getAttribute("placeholder") ??
      element.getAttribute("aria-placeholder") ??
      element.getAttribute("data-placeholder"),
    [...element.querySelectorAll("img[alt], svg title, [aria-label]")]
      .slice(0, 3)
      .map(
        (item) =>
          item.getAttribute("alt") ||
          item.getAttribute("aria-label") ||
          item.textContent,
      )
      .join(" "),
    input?.name.replace(/[_-]+/g, " "),
  ];
  for (const option of options) {
    const text = clean(option, limit);
    if (text) return text;
  }
  return "";
}

export function hintOf(element: Element): string {
  const parts = [
    element.id,
    element.getAttribute("name"),
    element.getAttribute("data-testid"),
    element.getAttribute("autocomplete"),
    element.getAttribute("class"),
    ...[...element.querySelectorAll("svg, use, i, img")]
      .slice(0, 3)
      .flatMap((item) => [
        item.getAttribute("class"),
        item.getAttribute("href"),
        item.getAttribute("data-icon"),
      ]),
  ];
  return clean(
    parts
      .filter(Boolean)
      .join(" ")
      .replace(/([a-z])([A-Z])/g, "$1 $2"),
    300,
  );
}

export function isSecret(element: Element): boolean {
  const input = inputOf(element);
  const fill = element.getAttribute("autocomplete") ?? "";
  return (
    input?.type === "password" ||
    /cc-|one-time-code|(?:current|new)-password/.test(fill) ||
    getComputedStyle(element).getPropertyValue("-webkit-text-security") ===
      "disc"
  );
}

export function valueOf(element: Element): string {
  const select = selectOf(element);
  if (select)
    return clean(
      [...select.selectedOptions].map((option) => option.text).join(", "),
    );
  const input = inputOf(element);
  if (input && ["checkbox", "radio"].includes(input.type))
    return input.checked ? "on" : "off";
  if (
    input &&
    ["submit", "button", "reset", "image", "file"].includes(input.type)
  )
    return "";
  const value =
    input?.value ??
    areaOf(element)?.value ??
    (isRich(element) ? (element as HTMLElement).innerText : "");
  if (!value.trim()) return "";
  return isSecret(element) ? "(hidden)" : clean(value, 200);
}

export const editable = (element: Element) =>
  typed.has(kindOf(element) ?? "") && !(element as HTMLInputElement).readOnly;

export const seeks = (element: Element) =>
  kindOf(element) === "searchbox" ||
  element.closest("[role=search], search") !== null ||
  /(?:^|[\s_-])(?:search|query|q)(?:$|[\s_-])/i.test(
    `${element.id} ${element.getAttribute("name") ?? ""} ${element.getAttribute("type") ?? ""}`,
  ) ||
  ((element as HTMLInputElement).form?.getAttribute("action") ?? "")
    .toLowerCase()
    .includes("search");

export function off(element: Element): boolean {
  return (
    element.matches(":disabled") ||
    element.getAttribute("aria-disabled") === "true"
  );
}

export function spotOf(element: Element): Spot {
  const box =
    [...element.getClientRects()].find(
      ({ width, height }) => width > 1 && height > 1,
    ) ?? element.getBoundingClientRect();
  let [x, y] = [box.left, box.top];
  for (let frame = frameOf(element); frame; frame = frameOf(frame)) {
    const outer = frame.getBoundingClientRect();
    x += outer.left + frame.clientLeft;
    y += outer.top + frame.clientTop;
  }
  return { x, y, width: box.width, height: box.height };
}

export function deepest(x: number, y: number): Element | null {
  let root: Document | ShadowRoot = document;
  let found: Element | null = null;
  for (let depth = 0; depth < 12; depth += 1) {
    const next: Element | null = root.elementFromPoint(x, y);
    if (!next || next === found) return found;
    found = next;
    if (next.shadowRoot) {
      root = next.shadowRoot;
      continue;
    }
    const inner = innerPage(next);
    if (!inner) return next;
    const box = next.getBoundingClientRect();
    x -= box.left + next.clientLeft;
    y -= box.top + next.clientTop;
    root = inner;
  }
  return found;
}

export function innerPage(element: Element): Document | null {
  if (element.tagName !== "IFRAME" && element.tagName !== "FRAME") return null;
  try {
    const page = (element as HTMLIFrameElement).contentDocument;
    return page?.body ? page : null;
  } catch {
    return null;
  }
}

export function focusedElement(): Element | null {
  let found = document.activeElement;
  for (let depth = 0; found && depth < 12; depth += 1) {
    const next: Element | null =
      found.shadowRoot?.activeElement ??
      innerPage(found)?.activeElement ??
      null;
    if (!isElement(next)) break;
    found = next;
  }
  return found;
}

export function within(inner: Element, outer: Element): boolean {
  let node: Node | null = inner;
  while (node) {
    if (node === outer) return true;
    node = node.parentNode ?? (node as ShadowRoot).host ?? null;
  }
  return false;
}

export function scroller(element: Element): HTMLElement | null {
  for (
    let node: Element | null = element;
    node;
    node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host ?? null
  ) {
    const { overflowY } = getComputedStyle(node);
    if (
      node.scrollHeight > node.clientHeight + 8 &&
      /auto|scroll|overlay/.test(overflowY)
    )
      return node as HTMLElement;
  }
  return null;
}
