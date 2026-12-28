export function replaceTags(
  text: string,
  swap: string | ((tag: string) => string),
): string {
  let out = "";
  let cursor = 0;
  for (;;) {
    const start = text.indexOf("<", cursor);
    const end = start < 0 ? -1 : text.indexOf(">", start + 1);
    if (end < 0) return out + text.slice(cursor);
    const tag = text.slice(start, end + 1);
    out += text.slice(cursor, start);
    out += typeof swap === "string" ? swap : swap(tag);
    cursor = end + 1;
  }
}

export function dropNestedTags(text: string): string {
  const out: string[] = [];
  const opened: number[] = [];
  for (const part of text.split(/([<>])/)) {
    if (part === ">" && opened.length) {
      out.length = opened.pop()!;
      continue;
    }
    if (part === "<") opened.push(out.length);
    out.push(part);
  }
  return out.join("");
}

export function removeBlocks(
  html: string,
  tags: readonly string[],
  replacement = " ",
): string {
  let out = html;
  for (const tag of tags) {
    const open = `<${tag}`;
    const close = `</${tag}`;
    const lower = out.toLowerCase();
    if (lower.length !== out.length) out = lower;
    let result = "";
    let cursor = 0;
    while (cursor < out.length) {
      const start = lower.indexOf(open, cursor);
      if (start < 0) {
        result += out.slice(cursor);
        break;
      }
      const after = lower[start + open.length];
      if (after && !/[\s/>]/.test(after)) {
        result += out.slice(cursor, start + open.length);
        cursor = start + open.length;
        continue;
      }
      result += out.slice(cursor, start) + replacement;
      const end = lower.indexOf(close, start + open.length);
      if (end < 0) break;
      const closed = lower.indexOf(">", end + close.length);
      cursor = closed < 0 ? out.length : closed + 1;
    }
    out = result;
  }
  return out;
}

export function replaceFences(
  text: string,
  replacement: string,
  dropUnfinished = false,
): string {
  const parts = text.split("```");
  let out = parts[0];
  for (let index = 1; index < parts.length; index += 2) {
    if (index + 1 < parts.length) out += replacement + parts[index + 1];
    else out += dropUnfinished ? replacement : `\`\`\`${parts[index]}`;
  }
  return out;
}

export function replaceCards(
  text: string,
  swap: (card: string, kind: string, json: string) => string,
): string {
  const opening = "```genyxo-";
  let out = "";
  let cursor = 0;
  let from = 0;
  for (;;) {
    const start = text.indexOf(opening, from);
    if (start < 0) return out + text.slice(cursor);
    let line = start + opening.length;
    while (/[a-z-]/.test(text[line] ?? "")) line += 1;
    if (line === start + opening.length || text[line] !== "\n") {
      from = line;
      continue;
    }
    const end = text.indexOf("\n```", line + 1);
    if (end < 0) return out + text.slice(cursor);
    out += text.slice(cursor, start);
    out += swap(
      text.slice(start, end + 4),
      text.slice(start + opening.length, line),
      text.slice(line + 1, end),
    );
    cursor = end + 4;
    from = cursor;
  }
}

export const plainLinks = (text: string) =>
  text.replace(/!?\[([^[\]]{0,1000})\]\([^()]{0,2000}\)/g, "$1");
