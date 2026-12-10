// Code blocks line by line: numbered, marked, and compared with an earlier
// version of the same code.

/**
 * Splits highlighted HTML into one string per source line. A token that spans
 * lines (a block comment, a template string) is closed at each line end and
 * reopened on the next, so every line is well-formed on its own.
 */
export function splitHighlightedLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let line = "";
  const tag = /<\/?span\b[^>]*>|\n/g;
  let last = 0;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    line += html.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0] === "\n") {
      lines.push(line + "</span>".repeat(open.length));
      line = open.join("");
    } else if (match[0].startsWith("</")) {
      open.pop();
      line += match[0];
    } else {
      open.push(match[0]);
      line += match[0];
    }
  }
  lines.push(line + html.slice(last) + "</span>".repeat(open.length));
  return lines;
}

/** Line numbers from "2,4-6" (as in ```js {2,4-6}). */
export function parseLineRanges(spec: string, max = 5000): Set<number> {
  const lines = new Set<number>();
  for (const part of spec.split(",")) {
    const range = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
    if (!range) continue;
    const from = Number(range[1]);
    const to = Math.min(Number(range[2] || range[1]), from + max);
    for (let line = from; line <= to; line++) lines.add(line);
  }
  return lines;
}

export type DiffLine = { kind: "same" | "added" | "removed"; text: string; oldLine?: number; newLine?: number };

/**
 * A line diff (longest common subsequence), with whitespace-only changes at
 * line ends ignored. Null when the versions are too long to compare quickly.
 */
export function diffLines(before: string, after: string): DiffLine[] | null {
  const a = before.replace(/\n+$/, "").split("\n");
  const b = after.replace(/\n+$/, "").split("\n");
  if (a.length * b.length > 4_000_000) return null;
  const same = (x: string, y: string) => x.trimEnd() === y.trimEnd();
  // Common lines at both ends need no table.
  let start = 0;
  while (start < a.length && start < b.length && same(a[start], b[start])) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && same(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      table[i][j] = same(a[start + i], b[start + j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const result: DiffLine[] = [];
  for (let k = 0; k < start; k++) result.push({ kind: "same", text: b[k], oldLine: k + 1, newLine: k + 1 });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && same(a[start + i], b[start + j])) {
      result.push({ kind: "same", text: b[start + j], oldLine: start + i + 1, newLine: start + j + 1 });
      i++;
      j++;
    } else if (i < n && (j >= m || table[i + 1][j] >= table[i][j + 1])) {
      // Removed lines first, then what replaced them, as in a unified diff.
      result.push({ kind: "removed", text: a[start + i], oldLine: start + i + 1 });
      i++;
    } else {
      result.push({ kind: "added", text: b[start + j], newLine: start + j + 1 });
      j++;
    }
  }
  for (let k = 0; k < a.length - endA; k++)
    result.push({ kind: "same", text: b[endB + k], oldLine: endA + k + 1, newLine: endB + k + 1 });
  return result;
}

/** How alike two versions are (0–1), by the share of lines they keep. */
export function similarity(before: string, after: string) {
  const diff = diffLines(before, after);
  if (!diff) return 0;
  const kept = diff.filter((line) => line.kind === "same" && line.text.trim()).length;
  const total = Math.max(1, Math.max(before.split("\n").filter((line) => line.trim()).length, after.split("\n").filter((line) => line.trim()).length));
  return kept / total;
}

export type CodeFence = { language: string; file: string; code: string };

/** The fenced code blocks of a Markdown answer. */
export function codeFences(markdown: string): CodeFence[] {
  const fences: CodeFence[] = [];
  const pattern = /^ {0,3}(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n {0,3}\1[ \t]*$/gm;
  for (let match = pattern.exec(markdown); match; match = pattern.exec(markdown)) {
    const info = match[2].trim();
    const language = (/^[\w#+.-]*/.exec(info)?.[0] || "").toLowerCase();
    const file = /file=(["']?)([^\s"'`]+)\1/.exec(info)?.[2]?.split("/").pop() || "";
    fences.push({ language, file, code: match[3] });
  }
  return fences;
}

/**
 * The earlier version of a code block: the same file, or else the same
 * language with most lines in common, from the answers before this one.
 */
export function findPreviousVersion(code: string, language: string, file: string, earlierAnswers: string[]): string | null {
  for (let index = earlierAnswers.length - 1; index >= 0; index--) {
    const candidates = codeFences(earlierAnswers[index]).filter((fence) => !fence.language.startsWith("genyxo-"));
    const byFile = file ? candidates.filter((fence) => fence.file === file) : [];
    const pool = byFile.length ? byFile : candidates.filter((fence) => !language || fence.language === language);
    let best: { code: string; score: number } | null = null;
    for (const fence of pool) {
      if (fence.code.trimEnd() === code.trimEnd()) return null;
      const score = byFile.length ? 1 : similarity(fence.code, code);
      if (!best || score > best.score) best = { code: fence.code, score };
    }
    if (best && best.score >= 0.4) return best.code;
  }
  return null;
}

export type WordChange = { kind: "same" | "added" | "removed"; text: string };

/** What changed between two versions of a passage, word by word (spaces kept with their words). */
export function diffWords(before: string, after: string): WordChange[] {
  const split = (text: string) => text.match(/\s*\S+|\s+$/g) || [];
  const a = split(before);
  const b = split(after);
  if (a.length * b.length > 2_000_000) return [{ kind: "removed", text: before }, { kind: "added", text: after }];
  const same = (x: string, y: string) => x.trim() === y.trim();
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) table[i][j] = same(a[i], b[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const result: WordChange[] = [];
  const push = (kind: WordChange["kind"], text: string) => {
    const last = result[result.length - 1];
    if (last && last.kind === kind) last.text += text;
    else result.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(a[i], b[j])) {
      push("same", b[j]);
      i++;
      j++;
    } else if (i < a.length && (j >= b.length || table[i + 1][j] >= table[i][j + 1])) push("removed", a[i++]);
    else push("added", b[j++]);
  }
  return result;
}
