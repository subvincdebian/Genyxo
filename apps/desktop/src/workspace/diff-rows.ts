export type RowKind = "same" | "add" | "remove";
export type Span = readonly [start: number, end: number];
export type DiffRow = Readonly<{
  kind: RowKind;
  before: number | null;
  after: number | null;
  text: string;
  mark?: Span;
}>;
export type DiffPart = Readonly<{
  before: number;
  after: number;
  rows: readonly DiffRow[];
}>;
export type FileDiff = Readonly<{
  binary: boolean;
  parts: readonly DiffPart[];
}>;
export type Gap = Readonly<{ before: number; after: number; count: number }>;

const heading = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const letter = /[\p{L}\p{N}_]/u;
const clean = (line: string) =>
  line.endsWith("\r") ? line.slice(0, -1) : line;

export const linesOf = (content: string): readonly string[] =>
  content === "" ? [] : content.replace(/\r?\n$/, "").split(/\r?\n/);

function changed(left: string, right: string): readonly [Span, Span] | null {
  const least = Math.min(left.length, right.length);
  let start = 0;
  while (start < least && left[start] === right[start]) start += 1;
  let tail = 0;
  while (
    tail < least - start &&
    left[left.length - 1 - tail] === right[right.length - 1 - tail]
  )
    tail += 1;
  while (start > 0 && letter.test(left[start - 1])) start -= 1;
  while (tail > 0 && letter.test(left[left.length - tail])) tail -= 1;
  const kept = left.slice(0, start) + left.slice(left.length - tail);
  if (kept.trim().length * 3 < least) return null;
  return [
    [start, left.length - tail],
    [start, right.length - tail],
  ];
}

function marked(rows: readonly DiffRow[]): readonly DiffRow[] {
  const next = [...rows];
  let at = 0;
  while (at < next.length) {
    if (next[at].kind !== "remove") {
      at += 1;
      continue;
    }
    const removed = at;
    while (next[at]?.kind === "remove") at += 1;
    const added = at;
    while (next[at]?.kind === "add") at += 1;
    const pairs = Math.min(added - removed, at - added);
    for (let index = 0; index < pairs; index += 1) {
      const left = next[removed + index];
      const right = next[added + index];
      const spans = changed(left.text, right.text);
      if (!spans) continue;
      if (spans[0][1] > spans[0][0])
        next[removed + index] = { ...left, mark: spans[0] };
      if (spans[1][1] > spans[1][0])
        next[added + index] = { ...right, mark: spans[1] };
    }
  }
  return next;
}

export function readDiff(source: string): FileDiff {
  const parts: DiffPart[] = [];
  let rows: DiffRow[] = [];
  let before = 0;
  let after = 0;
  let start: readonly [number, number] | null = null;
  const finish = () => {
    if (start && rows.length)
      parts.push({ before: start[0], after: start[1], rows: marked(rows) });
    rows = [];
  };
  const lines = source.replace(/\n$/, "").split("\n");
  for (const line of lines) {
    const found = heading.exec(line);
    if (found) {
      finish();
      before = Number(found[1]);
      after = Number(found[2]);
      start = [before, after];
      continue;
    }
    if (!start) continue;
    const text = clean(line.slice(1));
    if (line.startsWith("+")) {
      rows.push({ kind: "add", before: null, after, text });
      after += 1;
    } else if (line.startsWith("-")) {
      rows.push({ kind: "remove", before, after: null, text });
      before += 1;
    } else if (line.startsWith(" ") || line === "") {
      rows.push({ kind: "same", before, after, text });
      before += 1;
      after += 1;
    }
  }
  finish();
  return {
    binary: !parts.length && /^(Binary files |GIT binary patch)/m.test(source),
    parts,
  };
}

export function newFile(content: string): FileDiff {
  const rows = linesOf(content).map((text, index): DiffRow => ({
    kind: "add",
    before: null,
    after: index + 1,
    text,
  }));
  return {
    binary: false,
    parts: rows.length ? [{ before: 0, after: 1, rows }] : [],
  };
}

function edge(part: DiffPart): readonly [number, number] {
  let { before, after } = part;
  for (const row of part.rows) {
    if (row.before !== null) before = row.before + 1;
    if (row.after !== null) after = row.after + 1;
  }
  return [before, after];
}

export function gapBefore(diff: FileDiff, index: number): Gap | null {
  const part = diff.parts[index];
  if (!part || part.after === 0) return null;
  const [before, after] = index ? edge(diff.parts[index - 1]) : [1, 1];
  const count = part.after - after;
  return count > 0 ? { before, after, count } : null;
}

export function gapAfter(diff: FileDiff, total: number): Gap | null {
  const last = diff.parts.at(-1);
  if (!last) return null;
  const [before, after] = edge(last);
  const count = total - after + 1;
  return count > 0 ? { before, after, count } : null;
}

export const gapRows = (
  gap: Gap,
  content: readonly string[],
): readonly DiffRow[] =>
  content
    .slice(gap.after - 1, gap.after - 1 + gap.count)
    .map((text, index) => ({
      kind: "same",
      before: gap.before + index,
      after: gap.after + index,
      text,
    }));
