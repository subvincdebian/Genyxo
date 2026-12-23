export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "strong" | "em" | "strike"; children: readonly Inline[] }
  | { kind: "link"; href: string; children: readonly Inline[] }
  | { kind: "image"; href: string; alt: string }
  | { kind: "break" };
export type Block =
  | { kind: "paragraph"; children: readonly Inline[] }
  | { kind: "heading"; level: number; children: readonly Inline[] }
  | { kind: "code"; language: string; text: string; closed: boolean }
  | { kind: "quote"; blocks: readonly Block[] }
  | {
      kind: "list";
      ordered: boolean;
      start: number;
      items: readonly ListItem[];
    }
  | {
      kind: "table";
      head: readonly (readonly Inline[])[];
      rows: readonly (readonly (readonly Inline[])[])[];
    }
  | { kind: "rule" };
export type ListItem = Readonly<{
  checked: boolean | null;
  blocks: readonly Block[];
}>;

const fence = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/;
const heading = /^ {0,3}(#{1,6})\s+(.*?)\s*#*$/;
const rule = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const item = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*)|)$/;
const separator = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

export function splitBlocks(source: string): readonly string[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let open: string | null = null;
  const flush = () => {
    if (current.length) blocks.push(current.join("\n"));
    current = [];
  };
  for (const line of lines) {
    if (open !== null) {
      current.push(line);
      if (closes(line, open)) {
        open = null;
        flush();
      }
      continue;
    }
    const opening = fence.exec(line);
    if (opening) {
      flush();
      open = opening[1];
      current.push(line);
      continue;
    }
    const nested = /^\s+/.test(line) && current.some((row) => item.test(row));
    if (!line.trim()) {
      if (current.some((row) => item.test(row))) current.push(line);
      else flush();
      continue;
    }
    if (
      current.length &&
      !current.at(-1)?.trim() &&
      !nested &&
      !item.test(line)
    )
      flush();
    if (heading.test(line)) {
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
      index += 1;
      let closed = false;
      while (index < lines.length) {
        if (closes(lines[index], opening[1])) {
          closed = true;
          index += 1;
          break;
        }
        body.push(lines[index]);
        index += 1;
      }
      blocks.push({
        kind: "code",
        language: opening[2].trim().split(/\s+/)[0] ?? "",
        text: body.join("\n"),
        closed,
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
      blocks.push({ kind: "quote", blocks: parseLines(body, depth + 1) });
      continue;
    }
    if (
      line.includes("|") &&
      index + 1 < lines.length &&
      separator.test(lines[index + 1]) &&
      lines[index + 1].includes("-")
    ) {
      const head = cells(line);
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
        head: head.map(parseInline),
        rows: body.map((row) => row.map(parseInline)),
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
      !item.test(lines[index])
    ) {
      body.push(lines[index]);
      index += 1;
    }
    blocks.push({ kind: "paragraph", children: parseInline(body.join("\n")) });
  }
  return blocks;
}

const startsBlock = (line: string) =>
  fence.test(line) ||
  heading.test(line) ||
  rule.test(line) ||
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

const inline =
  /(`+)([\s\S]*?[^`])\1(?!`)|!\[([^\]]*)\]\(([^)\s]+)[^)]*\)|\[((?:[^[\]]|\[[^\]]*\])+)\]\(([^)\s]+)[^)]*\)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*(?!\s)([^*\n]+?)\*|(?<![\p{L}\p{N}_])_(?!\s)([^_\n]+?)_(?![\p{L}\p{N}_])|(https:\/\/[^\s<>()]+[^\s<>().,;:!?'"»])|\\([\\`*_{}[\]()#+\-.!|~>])|( {2,}\n|\n)/gu;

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
  let end = 0;
  for (const match of source.matchAll(inline)) {
    push(source.slice(end, match.index));
    end = match.index + match[0].length;
    const nested = (text: string) => parseInline(text, depth + 1);
    if (match[1]) result.push({ kind: "code", text: match[2].trim() });
    else if (match[4] !== undefined) {
      const href = safeLink(match[4]);
      if (href) result.push({ kind: "image", href, alt: match[3] });
      else push(match[3]);
    } else if (match[6] !== undefined) {
      const href = safeLink(match[6]);
      if (href) result.push({ kind: "link", href, children: nested(match[5]) });
      else push(match[5]);
    } else if (match[7] ?? match[8])
      result.push({ kind: "strong", children: nested(match[7] ?? match[8]) });
    else if (match[9])
      result.push({ kind: "strike", children: nested(match[9]) });
    else if (match[10] ?? match[11])
      result.push({ kind: "em", children: nested(match[10] ?? match[11]) });
    else if (match[12]) {
      const href = safeLink(match[12]);
      if (href)
        result.push({
          kind: "link",
          href,
          children: [{ kind: "text", text: match[12] }],
        });
      else push(match[12]);
    } else if (match[13]) push(match[13]);
    else if (match[14] === "\n") push("\n");
    else if (match[14]) result.push({ kind: "break" });
  }
  push(source.slice(end));
  return result;
}
