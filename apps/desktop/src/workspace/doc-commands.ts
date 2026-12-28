import { tableNode } from "./doc-dom.ts";

export const blockTags = ["p", "h1", "h2", "h3", "h4", "h5", "h6"] as const;
export type BlockTag = (typeof blockTags)[number];
export type DocAlign = "left" | "center" | "right";
export type DocState = Readonly<{
  block: BlockTag | "pre" | "blockquote";
  align: DocAlign;
  list: "ul" | "ol" | "task" | null;
  table: boolean;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  link: boolean;
}>;
export const calmState: DocState = {
  block: "p",
  align: "left",
  list: null,
  table: false,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  link: false,
};

const LINES = "p,h1,h2,h3,h4,h5,h6,li,pre,td,th";
const elementOf = (node: Node | null) =>
  node instanceof Element ? node : (node?.parentElement ?? null);

export function rangeIn(root: HTMLElement): Range | null {
  const selection = getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  return range && root.contains(range.commonAncestorContainer) ? range : null;
}

export function closestIn(root: HTMLElement, node: Node | null, query: string) {
  const found = elementOf(node)?.closest<HTMLElement>(query) ?? null;
  return found && found !== root && root.contains(found) ? found : null;
}

export function caretAt(node: Node, end = false) {
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(!end);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

type Path = readonly number[];
const pathTo = (root: Node, node: Node): Path => {
  const path: number[] = [];
  let current = node;
  while (current !== root && current.parentNode) {
    path.unshift(
      Array.prototype.indexOf.call(current.parentNode.childNodes, current),
    );
    current = current.parentNode;
  }
  return path;
};
const nodeAt = (root: Node, path: Path) =>
  path.reduce<Node>((node, at) => node.childNodes[at] ?? node, root);

export type Snapshot = Readonly<{
  nodes: readonly Node[];
  text: string;
  caret: Readonly<{ start: Path; from: number; end: Path; to: number }> | null;
}>;
export function takeSnapshot(root: HTMLElement, text: string): Snapshot {
  const range = rangeIn(root);
  return {
    nodes: [...root.childNodes].map((node) => node.cloneNode(true)),
    text,
    caret: range && {
      start: pathTo(root, range.startContainer),
      from: range.startOffset,
      end: pathTo(root, range.endContainer),
      to: range.endOffset,
    },
  };
}
const within = (node: Node, offset: number) =>
  Math.min(offset, node instanceof Text ? node.length : node.childNodes.length);
export function putSnapshot(root: HTMLElement, { nodes, caret }: Snapshot) {
  root.replaceChildren(...nodes.map((node) => node.cloneNode(true)));
  if (!caret) return;
  const start = nodeAt(root, caret.start);
  const end = nodeAt(root, caret.end);
  const range = document.createRange();
  range.setStart(start, within(start, caret.from));
  range.setEnd(end, within(end, caret.to));
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export class DocHistory<S extends Readonly<{ text: string }> = Snapshot> {
  private back: S[] = [];
  private ahead: S[] = [];
  private now: S | null = null;

  reset(snapshot: S) {
    this.back = [];
    this.ahead = [];
    this.now = snapshot;
  }
  push(snapshot: S) {
    if (this.now?.text === snapshot.text) {
      this.now = snapshot;
      return;
    }
    if (this.now) this.back.push(this.now);
    if (this.back.length > 120) this.back.shift();
    this.ahead = [];
    this.now = snapshot;
  }
  undo(): S | null {
    const previous = this.back.pop();
    if (!previous || !this.now) return null;
    this.ahead.push(this.now);
    this.now = previous;
    return previous;
  }
  redo(): S | null {
    const next = this.ahead.pop();
    if (!next || !this.now) return null;
    this.back.push(this.now);
    this.now = next;
    return next;
  }
  get canUndo() {
    return this.back.length > 0;
  }
  get canRedo() {
    return this.ahead.length > 0;
  }
}

function markAt(node: Node, offset: number) {
  const after = node.childNodes[offset];
  const beside = after ?? node.childNodes[offset - 1];
  return (root: HTMLElement): [Node, number] | null => {
    if (root.contains(node)) return [node, within(node, offset)];
    const parent = beside?.parentNode;
    if (!parent || !root.contains(parent)) return null;
    const at = Array.prototype.indexOf.call(parent.childNodes, beside);
    return [parent, after ? at : at + 1];
  };
}
function keeping(root: HTMLElement, change: () => void) {
  const range = rangeIn(root);
  const start = range && markAt(range.startContainer, range.startOffset);
  const end = range && markAt(range.endContainer, range.endOffset);
  change();
  const from = start?.(root);
  const to = end?.(root);
  if (!from || !to) return;
  const now = rangeIn(root);
  if (
    now?.startContainer === from[0] &&
    now.startOffset === from[1] &&
    now.endContainer === to[0] &&
    now.endOffset === to[1]
  )
    return;
  const next = document.createRange();
  next.setStart(...from);
  next.setEnd(...to);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(next);
}

const empty = () => {
  const node = document.createElement("p");
  node.append(document.createElement("br"));
  return node;
};
const isInline = (node: Node) =>
  node instanceof Text ||
  (node instanceof HTMLElement &&
    /^(?:A|B|STRONG|I|EM|U|S|STRIKE|DEL|CODE|SPAN|FONT|SUP|SUB|BR)$/.test(
      node.tagName,
    ));

export function tidy(root: HTMLElement) {
  keeping(root, () => {
    for (const node of root.querySelectorAll<HTMLElement>(
      "[style]:not([data-tex] *, [data-tex]), font:not([data-tex] *), span:not([data-tex] *, [data-tex])",
    )) {
      node.removeAttribute("style");
      if (/^(?:SPAN|FONT)$/.test(node.tagName))
        node.replaceWith(...node.childNodes);
    }
    for (const node of root.querySelectorAll<HTMLElement>(
      "p > ul, p > ol, p > table, p > pre, p > blockquote",
    ))
      node.parentElement?.replaceWith(...node.parentElement.childNodes);
    for (const node of root.querySelectorAll<HTMLElement>(
      ":is(ul, ol) > :is(ul, ol)",
    ))
      node.previousElementSibling?.append(node);
    for (const node of Array.from(root.childNodes)) {
      if (isInline(node)) {
        if (node instanceof Text && !node.data.trim()) {
          node.remove();
          continue;
        }
        const holder = document.createElement("p");
        node.replaceWith(holder);
        let next: ChildNode | null = node as ChildNode;
        while (next && isInline(next)) {
          holder.append(next);
          next = holder.nextSibling;
        }
      } else if (
        node instanceof HTMLDivElement &&
        node.dataset.tex === undefined
      ) {
        if ([...node.childNodes].every(isInline)) {
          const holder = document.createElement("p");
          holder.append(...node.childNodes);
          node.replaceWith(holder);
        } else node.replaceWith(...node.childNodes);
      }
    }
    const last = root.lastElementChild;
    if (!last || /^(?:PRE|TABLE|FIGURE|HR|DIV|BLOCKQUOTE)$/.test(last.tagName))
      root.append(empty());
  });
}

function linesOf(root: HTMLElement): HTMLElement[] {
  const range = rangeIn(root);
  if (!range) return [];
  const single = closestIn(root, range.startContainer, LINES);
  if (range.collapsed) return single ? [single] : [];
  const found = [...root.querySelectorAll<HTMLElement>(LINES)].filter(
    (node) => range.intersectsNode(node) && !node.closest("[data-tex]"),
  );
  return found.filter(
    (node) => !found.some((other) => other !== node && node.contains(other)),
  );
}

function rename(node: HTMLElement, tag: string): HTMLElement {
  if (node.tagName.toLowerCase() === tag) return node;
  const next = document.createElement(tag);
  next.append(...node.childNodes);
  if (node.dataset.align) next.dataset.align = node.dataset.align;
  node.replaceWith(next);
  return next;
}

function leaveList(item: HTMLElement): HTMLElement {
  const list = item.parentElement;
  const line = document.createElement("p");
  const nested: ChildNode[] = [];
  for (const node of Array.from(item.childNodes))
    if (isInline(node)) line.append(node);
    else nested.push(node);
  if (!line.childNodes.length) line.append(document.createElement("br"));
  if (!list || !/^[UO]L$/.test(list.tagName)) return line;
  const after = list.cloneNode(false) as HTMLElement;
  while (item.nextSibling) after.append(item.nextSibling);
  item.remove();
  const outer = list.parentElement?.closest("li");
  if (outer) {
    const next = document.createElement("li");
    next.append(...line.childNodes, ...nested);
    if (after.childNodes.length) next.append(after);
    outer.after(next);
    if (!list.childNodes.length) list.remove();
    return next;
  }
  list.after(line, ...nested, ...(after.childNodes.length ? [after] : []));
  if (!list.childNodes.length) list.remove();
  return line;
}

export function setBlock(
  root: HTMLElement,
  tag: BlockTag | "pre" | "blockquote",
) {
  const lines = linesOf(root).filter((node) => !/^T[DH]$/.test(node.tagName));
  if (!lines.length) return;
  keeping(root, () => {
    if (tag === "blockquote") {
      const quote = lines[0].closest("blockquote");
      if (quote) {
        quote.replaceWith(...quote.childNodes);
        return;
      }
      const tops = new Set(
        lines.map((node) => {
          let top = node;
          while (top.parentElement && top.parentElement !== root)
            top = top.parentElement;
          return top;
        }),
      );
      const holder = document.createElement("blockquote");
      [...tops][0].before(holder);
      holder.append(...tops);
      return;
    }
    if (tag === "pre") {
      if (lines.every((node) => node.tagName === "PRE")) {
        for (const node of lines) {
          const line = document.createElement("p");
          line.append(
            ...(node.firstElementChild?.childNodes ?? node.childNodes),
          );
          node.replaceWith(line);
        }
        return;
      }
      const block = document.createElement("pre");
      const code = document.createElement("code");
      const source = lines.map((node) => node.textContent ?? "").join("\n");
      code.append(
        source.trim()
          ? document.createTextNode(source)
          : document.createElement("br"),
      );
      block.append(code);
      const first = lines[0].tagName === "LI" ? leaveList(lines[0]) : lines[0];
      first.before(block);
      first.remove();
      for (const node of lines.slice(1)) node.remove();
      caretAt(code, true);
      return;
    }
    for (const node of lines) {
      if (node.tagName === "LI") rename(leaveList(node), tag);
      else if (node.tagName === "PRE") {
        const line = document.createElement(tag);
        line.append(...(node.firstElementChild?.childNodes ?? node.childNodes));
        node.replaceWith(line);
      } else rename(node, tag);
    }
  });
}

export function setList(root: HTMLElement, kind: "ul" | "ol" | "task") {
  const lines = linesOf(root).filter(
    (node) => !/^(?:T[DH]|PRE)$/.test(node.tagName),
  );
  if (!lines.length) return;
  const tag = kind === "ol" ? "OL" : "UL";
  const same = lines.every(
    (node) =>
      node.tagName === "LI" &&
      node.parentElement?.tagName === tag &&
      Boolean(node.dataset.task) === (kind === "task"),
  );
  keeping(root, () => {
    if (same) {
      for (const node of lines) leaveList(node);
      return;
    }
    let list: HTMLElement | null = null;
    for (const node of lines) {
      if (node.tagName === "LI") {
        const parent = node.parentElement;
        if (parent && parent.tagName !== tag) rename(parent, tag.toLowerCase());
        if (kind === "task") node.dataset.task ??= "open";
        else delete node.dataset.task;
        list = null;
        continue;
      }
      const item = document.createElement("li");
      item.append(...node.childNodes);
      if (kind === "task") item.dataset.task = "open";
      if (list && list.nextSibling === node) {
        node.remove();
        list.append(item);
        continue;
      }
      list = document.createElement(tag.toLowerCase());
      node.replaceWith(list);
      list.append(item);
    }
  });
}

export function moveItem(root: HTMLElement, deeper: boolean): boolean {
  const range = rangeIn(root);
  const item = closestIn(root, range?.startContainer ?? null, "li");
  if (!item) return false;
  keeping(root, () => {
    if (!deeper) {
      if (item.parentElement?.parentElement?.closest("li")) leaveList(item);
      return;
    }
    const previous = item.previousElementSibling;
    const list = item.parentElement;
    if (!(previous instanceof HTMLElement) || !list) return;
    const last = previous.lastElementChild;
    const nested =
      last && /^[UO]L$/.test(last.tagName)
        ? last
        : document.createElement(list.tagName.toLowerCase());
    if (nested !== last) previous.append(nested);
    nested.append(item);
  });
  return true;
}

export function setAlign(root: HTMLElement, align: DocAlign) {
  const cell = closestIn(
    root,
    rangeIn(root)?.startContainer ?? null,
    "td,th",
  ) as HTMLTableCellElement | null;
  const targets: Iterable<HTMLElement> = cell
    ? columnOf(cell)
    : linesOf(root).filter((node) => /^(?:P|H\d)$/.test(node.tagName));
  for (const node of targets)
    if (align === "left") delete node.dataset.align;
    else node.dataset.align = align;
}

const columnOf = (cell: HTMLTableCellElement) =>
  [...(cell.closest("table")?.rows ?? [])].flatMap(
    (row) => row.cells[cell.cellIndex] ?? [],
  );

export function insertBlock(root: HTMLElement, node: HTMLElement) {
  const range = rangeIn(root);
  let top = range?.startContainer ?? null;
  while (top && top.parentNode !== root) top = top.parentNode;
  if (top instanceof HTMLElement) {
    const blank =
      /^(?:P|H\d)$/.test(top.tagName) &&
      !top.textContent?.trim() &&
      !top.querySelector("[data-tex], img");
    if (blank) top.replaceWith(node);
    else top.after(node);
  } else root.append(node);
  if (!node.nextElementSibling) node.after(empty());
  const cell = node.querySelector<HTMLElement>("th,td,code");
  caretAt(cell ?? node.nextElementSibling ?? node);
}

export function insertInline(root: HTMLElement, node: Node) {
  const range = rangeIn(root);
  if (!range) {
    const line = document.createElement("p");
    line.append(node);
    root.append(line);
  } else {
    range.deleteContents();
    const filler = closestIn(root, range.startContainer, LINES);
    if (
      filler &&
      filler.childNodes.length === 1 &&
      filler.firstChild instanceof HTMLBRElement
    ) {
      filler.replaceChildren(node);
    } else range.insertNode(node);
  }
  const after = document.createRange();
  after.setStartAfter(node);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(after);
}

export type TableChange =
  | "row-below"
  | "column-right"
  | "delete-row"
  | "delete-column"
  | "delete-table";
export function changeTable(root: HTMLElement, change: TableChange) {
  const cell = closestIn(
    root,
    rangeIn(root)?.startContainer ?? null,
    "td,th",
  ) as HTMLTableCellElement | null;
  const table = cell?.closest("table");
  const row = cell?.closest("tr");
  if (!cell || !table || !row) return;
  const blank = (tag: "td" | "th", align?: string) => {
    const next = document.createElement(tag);
    if (align) next.dataset.align = align;
    next.append(document.createElement("br"));
    return next;
  };
  if (change === "row-below") {
    const next = document.createElement("tr");
    next.append(
      ...[...table.rows[0].cells].map((item) =>
        blank("td", item.dataset.align),
      ),
    );
    row.after(next);
    caretAt(next.cells[0]);
  } else if (change === "column-right") {
    const at = cell.cellIndex;
    for (const item of Array.from(table.rows))
      item.cells[at]?.after(blank(item.rowIndex ? "td" : "th"));
    const next = cell.nextElementSibling;
    if (next) caretAt(next);
  } else if (
    change === "delete-table" ||
    (change === "delete-row" && table.rows.length < 2) ||
    (change === "delete-column" && row.cells.length < 2)
  ) {
    const next = table.nextElementSibling ?? empty();
    if (!next.parentNode) table.after(next);
    table.remove();
    caretAt(next);
  } else if (change === "delete-row") {
    const next =
      row.nextElementSibling ?? row.previousElementSibling ?? table.rows[0];
    const head = row.rowIndex === 0;
    row.remove();
    if (head)
      for (const item of Array.from(table.rows[0].cells)) {
        const title = blank("th", item.dataset.align);
        title.replaceChildren(...item.childNodes);
        item.replaceWith(title);
      }
    const target = next.isConnected ? next.firstElementChild : null;
    if (target) caretAt(target);
  } else {
    const next = cell.nextElementSibling ?? cell.previousElementSibling;
    for (const item of columnOf(cell)) item.remove();
    if (next) caretAt(next);
  }
}

export function nextCell(root: HTMLElement, back: boolean): boolean {
  const cell = closestIn(
    root,
    rangeIn(root)?.startContainer ?? null,
    "td,th",
  ) as HTMLTableCellElement | null;
  const table = cell?.closest("table");
  if (!cell || !table) return false;
  const cells = [...table.querySelectorAll<HTMLElement>("td,th")];
  const next = cells[cells.indexOf(cell) + (back ? -1 : 1)];
  if (next) caretAt(next, true);
  else if (!back) changeTable(root, "row-below");
  return true;
}

export const blankTable = () =>
  tableNode(Array.from({ length: 3 }, () => [[], [], []]));

const START = /^(?:(#{1,4})|([-*])|(\d{1,2})[.)]|(>)|(\[ ?\]|\[x\])|(```\w*))$/;
export function autoFormat(root: HTMLElement): boolean {
  const range = rangeIn(root);
  const line = closestIn(root, range?.startContainer ?? null, "p");
  if (!range?.collapsed || !line || line.closest("li,td,th")) return false;
  const before = document.createRange();
  before.setStart(line, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const match = START.exec(before.toString());
  if (!match) return false;
  before.deleteContents();
  if (!line.textContent && !line.querySelector("[data-tex]"))
    line.replaceChildren(document.createElement("br"));
  caretAt(line);
  const [, hashes, bullet, number, quote, task, code] = match;
  if (hashes) setBlock(root, blockTags[hashes.length]);
  else if (bullet) setList(root, "ul");
  else if (number) {
    setList(root, "ol");
    const list = closestIn(
      root,
      rangeIn(root)?.startContainer ?? null,
      "ol",
    ) as HTMLOListElement | null;
    if (list && number !== "1") list.start = Number(number);
  } else if (quote) setBlock(root, "blockquote");
  else if (task) {
    setList(root, "task");
    const item = closestIn(root, rangeIn(root)?.startContainer ?? null, "li");
    if (item && task === "[x]") item.dataset.task = "done";
  } else if (code) setBlock(root, "pre");
  return true;
}

export function toggleCode(root: HTMLElement) {
  const range = rangeIn(root);
  if (!range) return;
  const inside = closestIn(root, range.startContainer, "code");
  if (inside && !inside.closest("pre")) {
    keeping(root, () => inside.replaceWith(...inside.childNodes));
    return;
  }
  if (range.collapsed || inside) return;
  const code = document.createElement("code");
  code.textContent = range.toString();
  range.deleteContents();
  range.insertNode(code);
  const next = document.createRange();
  next.selectNodeContents(code);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(next);
}

export function readState(root: HTMLElement): DocState | null {
  const range = rangeIn(root);
  if (!range) return null;
  const node = range.startContainer;
  const line = closestIn(root, node, LINES);
  const item = closestIn(root, node, "li");
  const cell = closestIn(root, node, "td,th");
  const tag = line?.tagName.toLowerCase();
  const align = (cell ?? line)?.dataset.align;
  const on = (name: string) => document.queryCommandState(name);
  return {
    block:
      tag === "pre"
        ? "pre"
        : closestIn(root, node, "blockquote")
          ? "blockquote"
          : (blockTags.find((name) => name === tag) ?? "p"),
    align: align === "center" || align === "right" ? align : "left",
    list: item
      ? item.dataset.task
        ? "task"
        : item.parentElement?.tagName === "OL"
          ? "ol"
          : "ul"
      : null,
    table: cell !== null,
    bold: on("bold"),
    italic: on("italic"),
    underline: on("underline"),
    strike: on("strikeThrough"),
    code: Boolean(closestIn(root, node, "code")) && tag !== "pre",
    link: closestIn(root, node, "a") !== null,
  };
}
