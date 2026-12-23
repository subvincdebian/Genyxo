const MAX_LINES = 50_000;
const CONTEXT = 3;

export interface DiffLine {
  readonly kind: 'context' | 'remove' | 'add';
  readonly text: string;
  readonly ending: 'lf' | 'crlf' | 'none';
  readonly oldLine: number | null;
  readonly newLine: number | null;
}

export interface PatchHunk {
  readonly id: string;
  readonly oldOffset: number;
  readonly newOffset: number;
  readonly oldCount: number;
  readonly newCount: number;
  readonly lines: readonly DiffLine[];
}

interface Operation {
  readonly kind: DiffLine['kind'];
  readonly raw: string;
}

function lines(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (start === text.length) return out;
    if (out.length >= MAX_LINES) throw new Error('Selected file exceeds 50,000 lines');
    out.push(text.slice(start, nl < 0 ? undefined : nl + 1));
    if (nl < 0) return out;
    start = nl + 1;
  }
}

function operations(a: string[], b: string[], reserve: (n: number) => void): Operation[] {
  const ops: Operation[] = [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    ops.push({ kind: 'context', raw: a[start] });
    start++;
  }
  let aEnd = a.length, bEnd = b.length;
  while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd--; bEnd--;
  }
  const m = aEnd - start, n = bEnd - start;
  const width = n + 1;
  let table: Uint32Array | undefined;
  if (m && n) {
    const cells = (m + 1) * width;
    reserve(cells);
    table = new Uint32Array(cells);
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        const x = i * width + j;
        table[x] = a[start + i] === b[start + j] ? 1 + table[x + width + 1] :
          Math.max(table[x + width], table[x + 1]);
      }
    }
  }
  let i = 0, j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a[start + i] === b[start + j]) {
      ops.push({ kind: 'context', raw: a[start + i] });
      i++; j++;
    } else if (i < m && (j === n || (table && table[(i + 1) * width + j] >= table[i * width + j + 1]))) {
      ops.push({ kind: 'remove', raw: a[start + i++] });
    } else ops.push({ kind: 'add', raw: b[start + j++] });
  }
  for (let s = aEnd; s < a.length; s++) ops.push({ kind: 'context', raw: a[s] });
  return ops;
}

export function buildHunks(path: string, before: string, after: string, reserve: (cells: number) => void): readonly PatchHunk[] {
  if (before === after) return Object.freeze([]);
  const ops = operations(lines(before), lines(after), reserve);
  const regions: { start: number; end: number }[] = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].kind === 'context') continue;
    const start = Math.max(0, i - CONTEXT);
    const end = Math.min(ops.length, i + CONTEXT + 1);
    const last = regions.at(-1);
    if (last && start <= last.end) last.end = end;
    else regions.push({ start, end });
  }
  let cursor = 0, oldOffset = 0, newOffset = 0;
  const result = regions.map(({ start, end }, hunkIndex) => {
    if (start < cursor) throw new Error('Diff produced overlapping hunks');
    while (cursor < start) {
      if (ops[cursor++].kind !== 'context') throw new Error('Diff omitted an edit');
      oldOffset++; newOffset++;
    }
    const oldStart = oldOffset, newStart = newOffset;
    const entries: DiffLine[] = [];
    while (cursor < end) {
      const { kind, raw } = ops[cursor++];
      const ending: DiffLine['ending'] = raw.endsWith('\r\n') ? 'crlf' : raw.endsWith('\n') ? 'lf' : 'none';
      entries.push(Object.freeze({
        kind, ending, text: ending === 'none' ? raw : raw.slice(0, ending === 'crlf' ? -2 : -1),
        oldLine: kind === 'add' ? null : ++oldOffset,
        newLine: kind === 'remove' ? null : ++newOffset,
      }));
    }
    return Object.freeze({
      id: path + ':' + (hunkIndex + 1),
      oldOffset: oldStart, newOffset: newStart,
      oldCount: oldOffset - oldStart, newCount: newOffset - newStart, lines: Object.freeze(entries),
    });
  });
  return Object.freeze(result);
}

export function unifiedHunk(hunk: PatchHunk, precedingDelta: number): string[] {
  // Header ranges use the preceding line for empty intervals; all other starts are 1-based.
  const oldStart = hunk.oldOffset + Number(hunk.oldCount > 0);
  const newStart = hunk.oldOffset + precedingDelta + Number(hunk.newCount > 0);
  const out = ['@@ -' + oldStart + ',' + hunk.oldCount + ' +' + newStart + ',' + hunk.newCount + ' @@\n'];
  for (const { kind, text, ending } of hunk.lines) {
    const marker = kind === 'add' ? '+' : kind === 'remove' ? '-' : ' ';
    out.push(marker + text + (ending === 'crlf' ? '\r\n' : '\n'));
    if (ending === 'none') out.push('\\ No newline at end of file\n');
  }
  return out;
}
