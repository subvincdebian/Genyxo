import { readMathTable } from "./math-table.ts";

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | {
      kind: "strong" | "em" | "strike" | "mark" | "sup" | "sub" | "kbd" | "u";
      children: readonly Inline[];
    }
  | { kind: "math"; tex: string; display: boolean }
  | { kind: "note"; id: string }
  | { kind: "link"; href: string; children: readonly Inline[] }
  | { kind: "image"; href: string; alt: string }
  | { kind: "break" };
export type Align = "left" | "right" | "center" | null;
export type Callout = "note" | "tip" | "important" | "warning" | "caution";
export type Block =
  | { kind: "paragraph"; children: readonly Inline[] }
  | { kind: "heading"; level: number; children: readonly Inline[] }
  | {
      kind: "code";
      language: string;
      name: string;
      text: string;
      closed: boolean;
    }
  | { kind: "math"; tex: string; closed: boolean }
  | { kind: "quote"; blocks: readonly Block[] }
  | {
      kind: "callout";
      tone: Callout;
      title: readonly Inline[];
      blocks: readonly Block[];
    }
  | {
      kind: "details";
      open: boolean;
      summary: readonly Inline[];
      blocks: readonly Block[];
    }
  | { kind: "note"; id: string; blocks: readonly Block[] }
  | {
      kind: "list";
      ordered: boolean;
      start: number;
      items: readonly ListItem[];
    }
  | {
      kind: "table";
      align: readonly Align[];
      head: readonly (readonly Inline[])[];
      rows: readonly (readonly (readonly Inline[])[])[];
    }
  | { kind: "rule" };
export type ListItem = Readonly<{
  checked: boolean | null;
  blocks: readonly Block[];
}>;

const fence = /^\s*(`{3,}|~{3,})\s*([^`]*)$/;
const heading = /^ {0,3}(#{1,6})\s+(.*?)\s*#*$/;
const rule = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const item = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*)|)$/;
const separator = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const noteLine = /^ {0,3}\[\^([^\]\s]+)\]:\s?(.*)$/;
const calloutLine = /^\[!(\w+)\][+-]?\s*(.*)$/;
const detailsOpen = /^ {0,3}<details(\s+open)?\s*>/i;
const environment = /^\\begin\{([a-zA-Z]+\*?)\}/;
const callouts: Readonly<Record<string, Callout>> = {
  note: "note",
  info: "note",
  abstract: "note",
  tip: "tip",
  hint: "tip",
  success: "tip",
  important: "important",
  question: "important",
  warning: "warning",
  attention: "warning",
  caution: "caution",
  danger: "caution",
  error: "caution",
};

const mathOpening = (line: string): readonly [string, string] | null => {
  const body = line.trimStart();
  if (body.startsWith("$$")) return ["$$", "$$"];
  if (body.startsWith("\\[")) return ["\\[", "\\]"];
  const begin = environment.exec(body);
  return begin ? ["", `\\end{${begin[1]}}`] : null;
};

function readMath(lines: readonly string[], index: number) {
  const pair = mathOpening(lines[index]);
  if (!pair) return null;
  const [open, close] = pair;
  const body: string[] = [];
  for (let at = index; at < lines.length; at += 1) {
    const line =
      at === index ? lines[at].trimStart().slice(open.length) : lines[at];
    const end = line.indexOf(close);
    if (end < 0) {
      body.push(line);
      continue;
    }
    if (!/^[\s.,;]*$/.test(line.slice(end + close.length))) return null;
    body.push(line.slice(0, open ? end : end + close.length));
    const tex = body.join("\n").trim();
    return tex ? { tex, closed: true, next: at + 1 } : null;
  }
  return { tex: body.join("\n").trim(), closed: false, next: lines.length };
}

const depthOf = (line: string) =>
  (line.match(/<details[\s>]/gi)?.length ?? 0) -
  (line.match(/<\/details>/gi)?.length ?? 0);

function readInfo(info: string) {
  const words = info.trim().split(/\s+/);
  const first = words[0] ?? "";
  const titled = /(?:title|file(?:name)?)=(?:"([^"]+)"|(\S+))/.exec(info);
  const joined = /^([\w+#-]+):(\S+\.\w+)$/.exec(first);
  if (joined) return { language: joined[1], name: joined[2] };
  if (/[\w/-]\.\w+$/.test(first))
    return { language: first.split(".").at(-1) ?? "", name: first };
  return {
    language: first.replace(/[{,].*$/, ""),
    name: titled ? (titled[1] ?? titled[2]) : "",
  };
}

export function splitBlocks(source: string): readonly string[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let open: ((line: string) => boolean) | null = null;
  let held = false;
  const flush = () => {
    if (current.length) blocks.push(current.join("\n"));
    current = [];
  };
  for (const [index, line] of lines.entries()) {
    if (open !== null) {
      current.push(line);
      if (open(line)) {
        open = null;
        if (!held) flush();
      }
      continue;
    }
    const listed = current.some((row) => item.test(row));
    const nested = /^\s+/.test(line) && listed;
    const quoted = current.length > 0 && /^ {0,3}>/.test(current[0]);
    const opening = fence.exec(line);
    const math = opening || nested ? null : readMath(lines, index);
    if (opening || math || detailsOpen.test(line)) {
      held = nested;
      if (!held) flush();
      current.push(line);
      if (opening) open = (row) => closes(row, opening[1]);
      else if (math) {
        const last = math.next - 1;
        let at = index;
        if (last > index) open = () => (at += 1) === last;
        else flush();
      } else {
        let depth = depthOf(line);
        if (depth > 0) open = (row) => (depth += depthOf(row)) <= 0;
        else if (!held) flush();
      }
      continue;
    }
    if (!line.trim()) {
      if (listed) current.push(line);
      else flush();
      continue;
    }
    if (
      (current.length &&
        !current.at(-1)?.trim() &&
        !nested &&
        !item.test(line)) ||
      noteLine.test(line) ||
      (quoted && calloutLine.test(line.replace(/^ {0,3}> ?/, "")))
    )
      flush();
    if (heading.test(line) && !nested) {
      flush();
      blocks.push(line);
      continue;
    }
    current.push(line);
  }
  flush();
  return blocks.map((block) => block.replace(/\n+$/, ""));
}

function closes(line: string, open: string) {
  const mark = line.trim();
  return (
    mark.length >= open.length &&
    [...mark].every((character) => character === open[0])
  );
}

export function parseMarkdown(source: string): readonly Block[] {
  return parseLines(source.replace(/\r\n?/g, "\n").split("\n"), 0);
}

const cellMath =
  /\$\$(?:\\.|[^$\\])+\$\$|\$(?![\s$])(?:\\.|[^$\\])*?(?<!\s)\$(?![\d$])/y;

const alignOf = (cell: string): Align =>
  /^:-+:$/.test(cell)
    ? "center"
    : /^-+:$/.test(cell)
      ? "right"
      : /^:-+$/.test(cell)
        ? "left"
        : null;

function cells(line: string): string[] {
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const result: string[] = [];
  let current = "";
  let code = false;
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (character === "\\" && body[index + 1] === "|") {
      current += "|";
      index += 1;
    } else if (character === "$" && !code) {
      cellMath.lastIndex = index;
      const math = cellMath.exec(body)?.[0] ?? character;
      current += math.replaceAll("\\|", "|");
      index += math.length - 1;
    } else if (character === "|" && !code) {
      result.push(current.trim());
      current = "";
    } else {
      if (character === "`") code = !code;
      current += character;
    }
  }
  result.push(current.trim());
  return result;
}

function parseLines(lines: readonly string[], depth: number): readonly Block[] {
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const opening = fence.exec(line);
    if (opening) {
      const body: string[] = [];
      const edge = new RegExp(`^\\s{0,${/^\s*/.exec(line)![0].length}}`);
      index += 1;
      let closed = false;
      while (index < lines.length) {
        if (closes(lines[index], opening[1])) {
          closed = true;
          index += 1;
          break;
        }
        body.push(lines[index].replace(edge, ""));
        index += 1;
      }
      blocks.push({
        kind: "code",
        ...readInfo(opening[2]),
        text: body.join("\n"),
        closed,
      });
      continue;
    }
    const math = readMath(lines, index);
    if (math) {
      const table = readMathTable(math.tex, math.closed);
      if (table)
        blocks.push({
          kind: "table",
          align: table.align,
          head: table.rows[0],
          rows: table.rows.slice(1),
        });
      else blocks.push({ kind: "math", tex: math.tex, closed: math.closed });
      index = math.next;
      continue;
    }
    const details = detailsOpen.exec(line);
    if (details && depth < 6) {
      const body: string[] = [];
      let level = 0;
      while (index < lines.length) {
        level += depthOf(lines[index]);
        body.push(lines[index]);
        index += 1;
        if (level <= 0) break;
      }
      const inner = body
        .join("\n")
        .replace(detailsOpen, "")
        .replace(/<\/details>\s*$/i, "");
      const summary = /^\s*<summary>([\s\S]*?)(?:<\/summary>|$)/i.exec(inner);
      blocks.push({
        kind: "details",
        open: Boolean(details[1]),
        summary: parseInline(
          (summary?.[1] ?? "").replace(/<[^>]*>/g, "").trim(),
        ),
        blocks: parseLines(
          inner.slice(summary?.[0].length ?? 0).split("\n"),
          depth + 1,
        ),
      });
      continue;
    }
    const note = noteLine.exec(line);
    if (note) {
      const body = [note[2]];
      index += 1;
      while (
        index < lines.length &&
        lines[index].trim() &&
        !noteLine.test(lines[index]) &&
        !startsBlock(lines[index])
      ) {
        body.push(lines[index].trim());
        index += 1;
      }
      blocks.push({
        kind: "note",
        id: note[1],
        blocks: parseLines(body, depth + 1),
      });
      continue;
    }
    const title = heading.exec(line);
    if (title) {
      blocks.push({
        kind: "heading",
        level: title[1].length,
        children: parseInline(title[2]),
      });
      index += 1;
      continue;
    }
    if (rule.test(line)) {
      blocks.push({ kind: "rule" });
      index += 1;
      continue;
    }
    if (/^ {0,3}>/.test(line) && depth < 6) {
      const body: string[] = [];
      while (index < lines.length && /^ {0,3}>/.test(lines[index])) {
        body.push(lines[index].replace(/^ {0,3}> ?/, ""));
        index += 1;
      }
      const label = calloutLine.exec(body[0]);
      const tone = label && callouts[label[1].toLowerCase()];
      blocks.push(
        label && tone
          ? {
              kind: "callout",
              tone,
              title: parseInline(label[2]),
              blocks: parseLines(body.slice(1), depth + 1),
            }
          : { kind: "quote", blocks: parseLines(body, depth + 1) },
      );
      continue;
    }
    if (startsTable(lines, index)) {
      const head = cells(line);
      const align = cells(lines[index + 1]).map(alignOf);
      const body: string[][] = [];
      index += 2;
      while (
        index < lines.length &&
        lines[index].trim() &&
        lines[index].includes("|")
      ) {
        const row = cells(lines[index]);
        body.push(head.map((_, column) => row[column] ?? ""));
        index += 1;
      }
      blocks.push({
        kind: "table",
        align: head.map((_, column) => align[column] ?? null),
        head: head.map((cell) => parseInline(cell)),
        rows: body.map((row) => row.map((cell) => parseInline(cell))),
      });
      continue;
    }
    const first = item.exec(line);
    if (first && depth < 6) {
      const ordered = /\d/.test(first[2]);
      const base = first[1].length;
      const items: ListItem[] = [];
      while (index < lines.length) {
        const next = item.exec(lines[index]);
        if (
          !next ||
          next[1].length > base + 1 ||
          next[1].length < base ||
          /\d/.test(next[2]) !== ordered
        )
          break;
        const indent = next[1].length + next[2].length + 1;
        const task = /^\[([ xX])\]\s+(.*)$/.exec(next[3] ?? "");
        const body = [task ? task[2] : (next[3] ?? "")];
        index += 1;
        while (index < lines.length) {
          const following = lines[index];
          if (!following.trim()) {
            const later = lines.slice(index + 1).find((row) => row.trim());
            if (later && /^\s*/.exec(later)![0].length > base) {
              body.push("");
              index += 1;
              continue;
            }
            index += 1;
            break;
          }
          const space = /^\s*/.exec(following)![0].length;
          if (space <= base && (item.test(following) || startsBlock(following)))
            break;
          body.push(following.slice(Math.min(space, indent)));
          index += 1;
        }
        items.push({
          checked: task ? task[1] !== " " : null,
          blocks: parseLines(body, depth + 1),
        });
      }
      blocks.push({
        kind: "list",
        ordered,
        start: ordered ? Number.parseInt(first[2], 10) : 1,
        items,
      });
      continue;
    }
    const body = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !startsBlock(lines[index]) &&
      !startsTable(lines, index) &&
      !item.test(lines[index])
    ) {
      body.push(lines[index]);
      index += 1;
    }
    blocks.push({ kind: "paragraph", children: parseInline(body.join("\n")) });
  }
  return blocks;
}

const startsTable = (lines: readonly string[], index: number) =>
  lines[index].includes("|") &&
  index + 1 < lines.length &&
  separator.test(lines[index + 1]) &&
  lines[index + 1].includes("-") &&
  cells(lines[index]).length === cells(lines[index + 1]).length;

const startsBlock = (line: string) =>
  fence.test(line) ||
  heading.test(line) ||
  rule.test(line) ||
  noteLine.test(line) ||
  detailsOpen.test(line) ||
  mathOpening(line) !== null ||
  /^ {0,3}>/.test(line);

export function safeLink(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const inline = new RegExp(
  [
    String.raw`(?<tick>` +
      "`+" +
      String.raw`)(?<code>[\s\S]*?[^` +
      "`" +
      String.raw`])\k<tick>(?!` +
      "`" +
      String.raw`)`,
    String.raw`\$\$(?<wide>(?:\\[\s\S]|[^$\\])+)\$\$`,
    String.raw`\\\[(?<square>[\s\S]+?)\\\]`,
    String.raw`\\\((?<round>[\s\S]+?)\\\)`,
    String.raw`(?<![\p{L}\p{N}$])\$(?![\s$])(?<math>(?:\\[\s\S]|[^$\\\n])*?(?:\\[\s\S]|[^\s$\\]))\$(?![\d$])`,
    String.raw`!\[(?<alt>[^\]]*)\]\((?<image>[^)\s]+)[^)]*\)`,
    String.raw`\[\^(?<note>[^\]\s]+)\]`,
    String.raw`\[(?<label>(?:[^[\]]|\[[^\]]*\])+)\]\((?<link>(?:[^()\s]|\([^()\s]*\))+)[^)]*\)`,
    String.raw`\*\*\*(?!\s)(?<both>[^*]+?)\*\*\*`,
    String.raw`\*\*(?!\s)(?<strong>[\s\S]+?)\*\*(?!\*)`,
    String.raw`(?<![\p{L}\p{N}_])__(?!\s)(?<bold>[\s\S]+?)__(?![\p{L}\p{N}_])`,
    String.raw`~~(?<strike>[\s\S]+?)~~`,
    String.raw`==(?![\s=])(?<mark>[^\n]+?)(?<![\s=])==(?!=)`,
    String.raw`\*(?![\s*])(?<em>[^*\n]+?)\*`,
    String.raw`(?<![\p{L}\p{N}_])_(?!\s)(?<slant>[^_\n]+?)_(?![\p{L}\p{N}_])`,
    String.raw`<(?<tag>kbd|sup|sub|mark|b|strong|i|em|s|u|del)>(?<inner>[^\n]*?)<\/\k<tag>>`,
    String.raw`(?<br><br\s*\/?>)`,
    String.raw`(?<![~\s])~(?<sub>[^\s~]{1,12})~(?!~)`,
    String.raw`(?<![\^\s])\^(?<sup>[^\s^]{1,12})\^`,
    String.raw`(?<url>https:\/\/[^\s<>()]+[^\s<>().,;:!?'"»*])`,
    String.raw`\\(?<escape>[\\` + "`" + String.raw`*_{}[\]()#+\-.!|~>$^=<])`,
    String.raw`(?<line> {2,}\n|\n)`,
  ].join("|"),
  "gu",
);
const tags = {
  kbd: "kbd",
  sup: "sup",
  sub: "sub",
  mark: "mark",
  b: "strong",
  strong: "strong",
  i: "em",
  em: "em",
  s: "strike",
  del: "strike",
  u: "u",
} as const;

export function parseInline(source: string, depth = 0): readonly Inline[] {
  if (depth > 6) return [{ kind: "text", text: source }];
  const result: Inline[] = [];
  const push = (text: string) => {
    if (!text) return;
    const last = result.at(-1);
    if (last?.kind === "text")
      result[result.length - 1] = { kind: "text", text: last.text + text };
    else result.push({ kind: "text", text });
  };
  const nested = (text: string) => parseInline(text, depth + 1);
  let end = 0;
  for (const match of source.matchAll(inline)) {
    push(source.slice(end, match.index));
    end = match.index + match[0].length;
    const found = match.groups as Readonly<Record<string, string | undefined>>;
    const formula = found.wide ?? found.square ?? found.round ?? found.math;
    const strong = found.strong ?? found.bold;
    const em = found.em ?? found.slant;
    if (found.code !== undefined)
      result.push({ kind: "code", text: found.code.trim() });
    else if (formula !== undefined)
      result.push({
        kind: "math",
        tex: formula.trim(),
        display: (found.wide ?? found.square) !== undefined,
      });
    else if (found.image !== undefined) {
      const href = safeLink(found.image);
      if (href) result.push({ kind: "image", href, alt: found.alt ?? "" });
      else push(found.alt ?? "");
    } else if (found.note) result.push({ kind: "note", id: found.note });
    else if (found.link !== undefined) {
      const label = found.label ?? "";
      const href = safeLink(found.link);
      if (href) result.push({ kind: "link", href, children: nested(label) });
      else push(label);
    } else if (found.both)
      result.push({
        kind: "strong",
        children: [{ kind: "em", children: nested(found.both) }],
      });
    else if (strong) result.push({ kind: "strong", children: nested(strong) });
    else if (found.strike)
      result.push({ kind: "strike", children: nested(found.strike) });
    else if (found.mark)
      result.push({ kind: "mark", children: nested(found.mark) });
    else if (em) result.push({ kind: "em", children: nested(em) });
    else if (found.tag)
      result.push({
        kind: tags[found.tag as keyof typeof tags],
        children: nested(found.inner ?? ""),
      });
    else if (found.sub)
      result.push({ kind: "sub", children: nested(found.sub) });
    else if (found.sup)
      result.push({ kind: "sup", children: nested(found.sup) });
    else if (found.url) {
      const href = safeLink(found.url);
      if (href)
        result.push({
          kind: "link",
          href,
          children: [{ kind: "text", text: found.url }],
        });
      else push(found.url);
    } else if (found.escape) push(found.escape);
    else if (found.line === "\n") push("\n");
    else if (found.br || found.line) result.push({ kind: "break" });
    else push(match[0]);
  }
  push(source.slice(end));
  return result;
}

export function plainText(nodes: readonly Inline[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case "text":
        case "code":
          return node.text;
        case "math":
          return node.tex;
        case "image":
          return node.alt;
        case "break":
          return "\n";
        case "note":
          return "";
        default:
          return plainText(node.children);
      }
    })
    .join("");
}

function isOpen(lines: readonly string[]) {
  let mark: string | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    if (mark !== null) {
      if (closes(lines[index], mark)) mark = null;
      continue;
    }
    const opening = fence.exec(lines[index]);
    if (opening) {
      mark = opening[1];
      continue;
    }
    const math = readMath(lines, index);
    if (math && !math.closed) return true;
    if (math) index = math.next - 1;
  }
  return mark !== null;
}

export function settle(source: string): string {
  const cut = source.lastIndexOf("\n\n");
  const at = cut < 0 ? 0 : cut + 2;
  const head = source.slice(0, at);
  let tail = source.slice(at);
  const lines = tail.split("\n");
  if (isOpen(source.split("\n"))) return source;
  const first = lines.findIndex((line) => /^\s*\|/.test(line));
  if (first >= 0 && !startsTable(lines, first))
    tail = lines.slice(0, first).join("\n");
  tail = tail
    .replace(/(^|\n)\s*(?:`{1,2}|~{1,2}|#{1,6}|[-+*]|\d+[.)]|> ?\[!\w*)$/, "$1")
    .replace(/<\/?\w*$/, "")
    .replace(
      /<(kbd|sup|sub|mark|b|strong|i|em|s|u|del)>([^<\n]*)$/,
      (all, tag: string, inner: string) => (inner ? `${all}</${tag}>` : ""),
    );
  if (/`/.test(tail)) {
    const open = tail.replace(/(`+)[\s\S]*?[^`]\1(?!`)/g, "");
    if (/`[^`]*$/.test(open))
      return (
        head + (tail.endsWith("`") ? tail.replace(/`+$/, "") : `${tail}\``)
      );
  }
  tail = tail
    .replace(/(^|[^\\])(?:\\\(|\\\[|\\)[^)\]\n]*$/, (all, before: string) =>
      /\\[([]/.test(all) || all.endsWith("\\") ? before : all,
    )
    .replace(
      /(^|[\s(])\$\$?(?![\d\s$])[^$\n]{0,160}\$?$/,
      (all, before: string) =>
        /[^\s$]\$$/.test(all) && !/^[\s(]?\$\$/.test(all) ? all : before,
    )
    .replace(/!\[[^\]\n]*(?:\]\([^)\n]*)?$/, "")
    .replace(/\[\^?([^\]\n]*)(?:\](?:\([^)\n]*)?)?$/, (all, label: string) =>
      all.startsWith("[^") || /^[ xX]?\]?$/.test(label) ? "" : label,
    );
  for (const mark of ["**", "~~", "=="]) {
    if (tail.split(mark).length % 2) continue;
    tail = tail.endsWith(mark)
      ? tail.slice(0, -mark.length)
      : `${tail.replace(mark === "**" ? /\*$/ : /[~=]$/, "")}${mark}`;
  }
  return (
    head +
    tail
      .replace(/(^|[^*])\*$/, "$1")
      .replace(/(^|[\s(])([*_])(?![\s*_])([^*_\n]+)$/, "$1$2$3$2")
  );
}
