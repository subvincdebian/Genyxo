import type { MathSegment } from "./math";

export type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};
export type CalloutTone = "note" | "tip" | "important" | "warning" | "caution";

const TONES: Readonly<Record<string, CalloutTone>> = {
  note: "note",
  info: "note",
  tip: "tip",
  hint: "tip",
  success: "tip",
  important: "important",
  warning: "warning",
  attention: "warning",
  caution: "caution",
  danger: "caution",
  error: "caution",
};
const PAIRED = new Set(["kbd", "sup", "sub", "mark", "details", "summary"]);
const MARKS =
  /GXMATH(\d+)Z|==(?![\s=])([^\n=]+?)(?<!\s)==|(?<![~\s])~([^\s~]{1,12})~(?!~)|(?<![\^\s])\^([^\s^]{1,12})\^/g;

const element = (tagName: string, children: HastNode[], properties: Record<string, unknown> = {}): HastNode => ({
  type: "element",
  tagName,
  properties,
  children,
});
const text = (value: string): HastNode => ({ type: "text", value });

function splitText(value: string, segments: readonly MathSegment[]): HastNode[] {
  const nodes: HastNode[] = [];
  let end = 0;
  for (const match of value.matchAll(MARKS)) {
    if (match.index > end) nodes.push(text(value.slice(end, match.index)));
    end = match.index + match[0].length;
    if (match[1] !== undefined)
      nodes.push(segments[Number(match[1])] ? element("span", [], { dataMath: match[1] }) : text(match[0]));
    else if (match[2] !== undefined) nodes.push(element("mark", [text(match[2])]));
    else if (match[3] !== undefined) nodes.push(element("sub", [text(match[3])]));
    else nodes.push(element("sup", [text(match[4])]));
  }
  if (end < value.length) nodes.push(text(value.slice(end)));
  return nodes;
}

/** Turns the few HTML tags answers use into elements; any other HTML stays plain text. */
function pairTags(children: HastNode[]): HastNode[] {
  const tokens = children.flatMap((child) =>
    child.type === "raw"
      ? (child.value ?? "")
          .split(/(<\/?(?:kbd|sup|sub|mark|details|summary)(?:\s+open)?\s*>|<br\s*\/?>)/i)
          .filter(Boolean)
          .map((value) => ({ type: "raw", value }))
      : [child],
  );
  const root: HastNode = { type: "root", children: [] };
  const stack: HastNode[] = [root];
  const top = () => stack[stack.length - 1];
  for (const node of tokens) {
    const tag = node.type === "raw" ? /^<(\/)?(\w+)(\s+open)?\s*\/?>$/.exec(node.value ?? "") : null;
    const name = tag?.[2].toLowerCase() ?? "";
    if (name === "br") top().children!.push(element("br", []));
    else if (tag && PAIRED.has(name) && !tag[1]) {
      const opened = element(name, [], tag[3] ? { open: true } : {});
      top().children!.push(opened);
      stack.push(opened);
    } else if (tag && PAIRED.has(name)) {
      const at = stack.findLastIndex((item) => item.tagName === name);
      if (at > 0) stack.length = at;
    } else top().children!.push(node.type === "raw" ? text(node.value ?? "") : node);
  }
  return root.children!;
}

function readCallout(node: HastNode) {
  const children = node.children!.filter((child) => child.type !== "text" || child.value?.trim());
  const first = children[0];
  const lead = first?.tagName === "p" ? first.children?.[0] : undefined;
  const match = lead?.type === "text" ? /^\[!(\w+)\][+-]?[ \t]*([^\n]*)(?:\n|$)/.exec(lead.value ?? "") : null;
  const tone = match && TONES[match[1].toLowerCase()];
  if (!match || !tone) return;
  lead!.value = lead!.value!.slice(match[0].length);
  const rest = first.children!.filter((child, index) => index > 0 || Boolean(child.value));
  if (rest[0]?.tagName === "br") rest.shift();
  first.children = rest;
  node.tagName = "aside";
  node.properties = { dataTone: tone, dataTitle: match[2].trim() };
  node.children = rest.length ? children : children.slice(1);
}

function visit(node: HastNode, segments: readonly MathSegment[]) {
  if (!node.children || node.tagName === "code" || node.tagName === "pre") return;
  node.children = pairTags(node.children).flatMap((child) =>
    child.type === "text" ? splitText(child.value ?? "", segments) : [child],
  );
  for (const child of node.children) visit(child, segments);
  if (node.tagName === "blockquote") readCallout(node);
  node.children = node.children.map((child) => {
    const only = child.tagName === "p" && child.children?.length === 1 ? child.children[0] : null;
    const index = only?.properties?.dataMath;
    return index !== undefined && segments[Number(index)]?.display ? only! : child;
  });
}

/** Rehype plugin: formulas, callouts, highlights, keys, sub- and superscripts and foldable sections. */
export const answerFormat = (segments: readonly MathSegment[]) => () => (tree: unknown) =>
  visit(tree as HastNode, segments);

export const nodeText = (node: HastNode): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(nodeText).join("");

export const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const INLINE = new Set(["strong", "em", "del", "code", "a", "br", "sub", "sup", "mark", "kbd"]);

/** A table cell as HTML: only the inline tags answers use, everything else as escaped text. */
export function cellHtml(node: HastNode, math: (index: number) => string): string {
  if (node.type === "text") return escapeHtml(node.value ?? "");
  const index = node.properties?.dataMath;
  if (index !== undefined) return math(Number(index));
  const inner = (node.children ?? []).map((child) => cellHtml(child, math)).join("");
  const tag = node.tagName ?? "";
  if (!INLINE.has(tag)) return inner;
  if (tag === "br") return "<br>";
  if (tag !== "a") return `<${tag}>${inner}</${tag}>`;
  const href = String(node.properties?.href ?? "");
  return /^https?:/i.test(href)
    ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
    : inner;
}

/** While an answer is being written, half-typed marks at its end stay hidden. */
export function settleAnswer(markdown: string): string {
  let fence = "";
  for (const line of markdown.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
    if (!fence) fence = mark;
    else if (mark.startsWith(fence) && line.trim() === mark) fence = "";
  }
  if (fence) return markdown;
  const at = markdown.lastIndexOf("\n\n") + 2;
  const head = at < 2 ? "" : markdown.slice(0, at);
  let tail = at < 2 ? markdown : markdown.slice(at);
  const lines = tail.split("\n");
  const row = lines.findIndex((line) => /^\s*\|/.test(line));
  const columns = (line = "") => line.split("|").length;
  if (row >= 0 && !(/^[\s|:-]+$/.test(lines[row + 1] ?? "") && columns(lines[row]) === columns(lines[row + 1])))
    tail = lines.slice(0, row).join("\n");
  tail = tail
    .replace(/(^|\n)\s*(?:`{1,2}|#{1,6}|> ?\[!\w*)$/, "$1")
    .replace(/<\/?\w*$/, "")
    .replace(/!?\[([^\]\n]*)(?:\]\([^)\n]*)?$/, "$1");
  if (tail.split("**").length % 2 === 0)
    tail = tail.endsWith("**") ? tail.slice(0, -2) : `${tail.replace(/\*$/, "")}**`;
  return head + tail;
}
