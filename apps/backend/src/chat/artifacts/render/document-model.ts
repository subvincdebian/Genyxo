export type Align = "left" | "center" | "right";
export type TextStyle = Readonly<{
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  underline?: boolean;
  code?: boolean;
  script?: "sup" | "sub";
  link?: string;
}>;
export type Inline =
  | Readonly<{ kind: "text"; text: string; style: TextStyle }>
  | Readonly<{ kind: "math"; tex: string }>
  | Readonly<{ kind: "break" }>;
export type ListItem = Readonly<{
  checked: boolean | null;
  blocks: readonly Block[];
}>;
export type Block =
  | Readonly<{
      kind: "heading";
      level: number;
      align: Align;
      inlines: readonly Inline[];
    }>
  | Readonly<{ kind: "text"; align: Align; inlines: readonly Inline[] }>
  | Readonly<{
      kind: "list";
      ordered: boolean;
      start: number;
      items: readonly ListItem[];
    }>
  | Readonly<{ kind: "quote"; blocks: readonly Block[] }>
  | Readonly<{
      kind: "table";
      align: readonly Align[];
      rows: readonly (readonly (readonly Inline[])[])[];
    }>
  | Readonly<{ kind: "code"; text: string }>
  | Readonly<{ kind: "math"; tex: string }>
  | Readonly<{ kind: "image"; url: string; alt: string }>
  | Readonly<{ kind: "rule" }>
  | Readonly<{ kind: "page" }>;
export type DocumentModel = Readonly<{
  blocks: readonly Block[];
  images: readonly string[];
}>;
export type RenderInput = Readonly<{
  title: string;
  blocks: readonly Block[];
  pictures: ReadonlyMap<string, Buffer>;
}>;

const MAX_DEPTH = 8;
const LIST = /^( *)([-*+•]|\d{1,9}[.)])( +|$)/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,}\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const PAGE =
  /^\s*(?:\\pagebreak|\\newpage|<div[^>]*page-break[^>]*>\s*<\/div>)\s*$/i;
const PLACED = /^\s*<(p|h[1-6]|div|center)\b([^>]*)>([\s\S]*?)<\/\1>\s*$/i;
const PLACED_START = /^\s*<(p|h[1-6]|div|center)\b[^>]*>/i;
const IMAGE = /^\s*!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)\s*$/;
const MARKS =
  /\\([\\`*_{}[\]()#+\-.!|<>~$])|(`+)([\s\S]*?[^`])\2(?!`)|\$\$([\s\S]+?)\$\$|\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)|\\\(([\s\S]+?)\\\)|!\[([^\]]*)\]\([^)]*\)|\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)|<br\s*\/?>|<(u|b|i|strong|em|sup|sub|s|code)>([\s\S]*?)<\/\10>|\*\*\*(?=\S)([\s\S]*?\S)\*\*\*|\*\*(?=\S)([\s\S]*?\S)\*\*|(?<![\p{L}\p{N}_])__(?=[^\s_])([\s\S]*?[^\s_])__(?![\p{L}\p{N}_])|~~(?=\S)([\s\S]*?\S)~~|\*(?=[^\s*])((?:[^*]|\*\*[^*]+\*\*)*?[^\s*])\*(?!\*)|(?<![\p{L}\p{N}_])_(?=[^\s_])([^_]*?[^\s_])_(?![\p{L}\p{N}_])/giu;
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

const plain = (text: string) =>
  text.replace(
    /&(?:#(\d{1,7})|([a-z]+));/gi,
    (whole, code: string | undefined, name: string | undefined) => {
      const point = Number(code);
      if (code)
        return point > 31 && point <= 0x10ffff && (point & 0xf800) !== 0xd800
          ? String.fromCodePoint(point)
          : "";
      return ENTITIES[(name ?? "").toLowerCase()] ?? whole;
    },
  );

const tagStyle: Readonly<Record<string, TextStyle>> = {
  u: { underline: true },
  b: { bold: true },
  strong: { bold: true },
  i: { italic: true },
  em: { italic: true },
  s: { strike: true },
  code: { code: true },
  sup: { script: "sup" },
  sub: { script: "sub" },
};

export function readInline(
  source: string,
  style: TextStyle = {},
  depth = 0,
): Inline[] {
  const out: Inline[] = [];
  const say = (text: string) => {
    if (text) out.push({ kind: "text", text: plain(text), style });
  };
  const nest = (text: string, extra: TextStyle) =>
    out.push(
      ...(depth < MAX_DEPTH
        ? readInline(text, { ...style, ...extra }, depth + 1)
        : ([{ kind: "text", text, style }] as const)),
    );
  let at = 0;
  for (const match of source.matchAll(MARKS)) {
    say(source.slice(at, match.index));
    at = match.index + match[0].length;
    const [whole, escaped, , code, display, tex, paren, alt] = match;
    const [label, link, tag, tagged, both, bold, bold2] = match.slice(8);
    const [strike, italic, italic2] = match.slice(15);
    if (escaped) out.push({ kind: "text", text: escaped, style });
    else if (code !== undefined)
      out.push({
        kind: "text",
        text: code.trim() || code,
        style: { ...style, code: true },
      });
    else if (display ?? tex ?? paren)
      out.push({ kind: "math", tex: (display ?? tex ?? paren).trim() });
    else if (link !== undefined)
      nest(label, /^https?:\/\//i.test(link) ? { link } : {});
    else if (tag) nest(tagged, tagStyle[tag.toLowerCase()] ?? {});
    else if (both) nest(both, { bold: true, italic: true });
    else if (bold ?? bold2) nest(bold ?? bold2, { bold: true });
    else if (strike) nest(strike, { strike: true });
    else if (italic ?? italic2) nest(italic ?? italic2, { italic: true });
    else if (/^<br/i.test(whole)) out.push({ kind: "break" });
    else if (alt !== undefined) say(alt);
  }
  say(source.slice(at));
  return out;
}

const readLines = (lines: readonly string[]) =>
  lines.flatMap((line, index): Inline[] => {
    const hard = /(?: {2,}|\\)$/.test(line) && index < lines.length - 1;
    const parsed = readInline(line.trim().replace(/\\$/, ""));
    if (index === lines.length - 1) return parsed;
    return [
      ...parsed,
      hard ? { kind: "break" } : { kind: "text", text: " ", style: {} },
    ];
  });

function readParagraph(lines: readonly string[]) {
  const text = lines.join("\n");
  return /\$|`|\*|_|\[|</.test(text) && !/(?: {2,}|\\)\n/.test(text)
    ? readInline(text.replace(/\s*\n\s*/g, " ").trim())
    : readLines(lines);
}

export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let guard = "";
  const source = line.trim().replace(/^\|/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\" && index + 1 < source.length) {
      const next = source[index + 1];
      cell += next === "|" ? (guard === "$" ? "\\|" : "|") : char + next;
      index += 1;
    } else if (char === "|" && !guard) {
      cells.push(cell.trim());
      cell = "";
    } else {
      if (char === "`" || char === "$")
        guard =
          guard === char
            ? ""
            : guard || !source.includes(char, index + 1)
              ? guard
              : char;
      cell += char;
    }
  }
  if (cell.trim()) cells.push(cell.trim());
  return cells;
}

const alignOf = (value: string | undefined): Align =>
  value === "center" || value === "right" ? value : "left";

function readPlaced(source: string): Block[] | null {
  const match = PLACED.exec(source);
  if (!match) return null;
  const tag = match[1].toLowerCase();
  const align =
    tag === "center"
      ? "center"
      : alignOf(
          /(?:align\s*=\s*["']?|text-align\s*:\s*)(left|center|right)/i
            .exec(match[2])?.[1]
            .toLowerCase(),
        );
  if (tag === "div" && /<(?:p|h[1-6]|div)\b/i.test(match[3]))
    return readBlocks(match[3].split("\n"), 1);
  const inlines = match[3]
    .trim()
    .split(/\n+/)
    .flatMap((line, index): Inline[] => [
      ...(index && line.trim() ? [{ kind: "break" } as const] : []),
      ...readInline(line.trim()),
    ]);
  return [
    tag.startsWith("h")
      ? { kind: "heading", level: Number(tag[1]), align, inlines }
      : { kind: "text", align, inlines },
  ];
}

const opens = (line: string) =>
  HEADING.test(line) ||
  RULE.test(line) ||
  FENCE.test(line) ||
  PAGE.test(line) ||
  PLACED_START.test(line) ||
  IMAGE.test(line) ||
  /^\s*(?:>|\$\$|\\\[)/.test(line) ||
  LIST.test(line);

function readBlocks(lines: readonly string[], depth = 0): Block[] {
  const out: Block[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    if (!line.trim()) {
      at += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      at += 1;
      while (
        at < lines.length &&
        !(
          lines[at].trim().startsWith(fence[1]) &&
          /^[`~]+\s*$/.test(lines[at].trim())
        )
      )
        body.push(lines[at++]);
      at += 1;
      out.push(
        fence[2].trim() === "math"
          ? { kind: "math", tex: body.join("\n") }
          : { kind: "code", text: body.join("\n") },
      );
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push({
        kind: "heading",
        level: heading[1].length,
        align: "left",
        inlines: readInline(heading[2]),
      });
      at += 1;
      continue;
    }
    if (PAGE.test(line) || RULE.test(line)) {
      out.push({ kind: PAGE.test(line) ? "page" : "rule" });
      at += 1;
      continue;
    }
    const formula = /^\s*(\$\$|\\\[)([\s\S]*)$/.exec(line);
    if (formula) {
      const close = formula[1] === "$$" ? "$$" : "\\]";
      let tex = formula[2];
      let end = at;
      while (!tex.includes(close) && end + 1 < lines.length)
        tex += `\n${lines[(end += 1)]}`;
      const stop = tex.indexOf(close);
      if (stop >= 0 && !tex.slice(stop + 2).trim()) {
        out.push({ kind: "math", tex: tex.slice(0, stop).trim() });
        at = end + 1;
        continue;
      }
    }
    if (PLACED_START.test(line)) {
      let end = at;
      let source = line;
      while (!PLACED.test(source) && end + 1 < lines.length && end - at < 60)
        source += `\n${lines[(end += 1)]}`;
      const placed = depth < MAX_DEPTH ? readPlaced(source) : null;
      if (placed) {
        out.push(...placed);
        at = end + 1;
        continue;
      }
    }
    const image = IMAGE.exec(line);
    if (image) {
      out.push({ kind: "image", alt: image[1], url: image[2] });
      at += 1;
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      const body: string[] = [];
      while (at < lines.length && /^ {0,3}>/.test(lines[at]))
        body.push(lines[at++].replace(/^ {0,3}> ?/, ""));
      out.push({
        kind: "quote",
        blocks: depth < MAX_DEPTH ? readBlocks(body, depth + 1) : [],
      });
      continue;
    }
    const marker = LIST.exec(line);
    if (marker && depth < MAX_DEPTH) {
      const [list, next] = readList(lines, at, marker, depth);
      out.push(list);
      at = next;
      continue;
    }
    if (
      line.includes("|") &&
      at + 1 < lines.length &&
      DIVIDER.test(lines[at + 1]) &&
      lines[at + 1].includes("-") &&
      splitRow(line).length === splitRow(lines[at + 1]).length
    ) {
      const align = splitRow(lines[at + 1]).map((cell): Align =>
        cell.endsWith(":")
          ? cell.startsWith(":")
            ? "center"
            : "right"
          : "left",
      );
      const rows = [splitRow(line)];
      at += 2;
      while (at < lines.length && lines[at].trim() && lines[at].includes("|"))
        rows.push(splitRow(lines[at++]));
      out.push({
        kind: "table",
        align,
        rows: rows.map((row) =>
          align.map((_cell, index) => readInline(row[index] ?? "")),
        ),
      });
      continue;
    }
    const body = [line];
    at += 1;
    while (at < lines.length && lines[at].trim() && !opens(lines[at]))
      body.push(lines[at++]);
    const inlines = readParagraph(body);
    if (inlines.length === 1 && inlines[0].kind === "math")
      out.push({ kind: "math", tex: inlines[0].tex });
    else out.push({ kind: "text", align: "left", inlines });
  }
  return out;
}

function readList(
  lines: readonly string[],
  from: number,
  first: RegExpExecArray,
  depth: number,
): [Block, number] {
  const base = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  let at = from;
  while (at < lines.length) {
    const marker = LIST.exec(lines[at]);
    if (
      !marker ||
      marker[1].length < base ||
      marker[1].length > base + 1 ||
      /\d/.test(marker[2]) !== ordered ||
      RULE.test(lines[at])
    )
      break;
    const inner = marker[1].length + marker[2].length + 1;
    const body = [lines[at].slice(marker[0].length)];
    at += 1;
    while (at < lines.length) {
      const line = lines[at];
      const indent = line.length - line.trimStart().length;
      if (!line.trim()) {
        const next = lines[at + 1] ?? "";
        const nextIndent = next.length - next.trimStart().length;
        if (!next.trim() || nextIndent < Math.min(inner, base + 2)) break;
        body.push("");
      } else if (indent > base + 1)
        body.push(line.slice(Math.min(indent, inner)));
      else if (opens(line)) break;
      else body.push(line.trim());
      at += 1;
    }
    const task = /^\[([ xX])\]\s+/.exec(body[0]);
    if (task) body[0] = body[0].slice(task[0].length);
    items.push({
      checked: task ? task[1] !== " " : null,
      blocks: readBlocks(body, depth + 1),
    });
    let next = at;
    while (next < lines.length && !lines[next].trim()) next += 1;
    const following = LIST.exec(lines[next] ?? "");
    if (
      following &&
      Math.abs(following[1].length - base) <= 1 &&
      /\d/.test(following[2]) === ordered
    )
      at = next;
  }
  return [
    {
      kind: "list",
      ordered,
      start: ordered ? Number.parseInt(first[2], 10) : 1,
      items,
    },
    at,
  ];
}

const imagesOf = (blocks: readonly Block[]): string[] =>
  blocks.flatMap((block) =>
    block.kind === "image"
      ? [block.url]
      : block.kind === "quote"
        ? imagesOf(block.blocks)
        : block.kind === "list"
          ? block.items.flatMap((item) => imagesOf(item.blocks))
          : [],
  );

export function readDocument(source: string): DocumentModel {
  const blocks = readBlocks(
    source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"),
  );
  while (blocks.at(-1)?.kind === "page") blocks.pop();
  return { blocks, images: imagesOf(blocks) };
}

export function titleGroups(blocks: readonly Block[]): readonly number[] {
  const end = blocks.findIndex((block) => block.kind === "page");
  const page = blocks.slice(0, end < 0 ? 0 : end);
  const plain = page.flatMap((block) =>
    block.kind === "text" || block.kind === "heading" ? [block] : [],
  );
  if (
    !page.length ||
    plain.length !== page.length ||
    page.length > 24 ||
    plain.filter((block) => block.align !== "left").length < page.length / 2
  )
    return [];
  const starts: number[] = [];
  let titled = false;
  plain.forEach((block, index) => {
    if (!index) {
      titled = block.kind === "heading";
      return;
    }
    const title = block.kind === "heading" && !titled;
    if (title || block.align !== plain[index - 1].align) starts.push(index);
    titled ||= title;
  });
  return starts;
}

export const textOf = (inlines: readonly Inline[]) =>
  inlines
    .map((node) =>
      node.kind === "text" ? node.text : node.kind === "math" ? node.tex : " ",
    )
    .join("");
