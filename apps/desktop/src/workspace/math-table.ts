import type { Align, Inline } from "./markdown-parser.ts";

export type MathTable = Readonly<{
  align: readonly Align[];
  rows: readonly (readonly (readonly Inline[])[])[];
}>;

const shape =
  /^\\begin\{(array|tabular)\}\s*(?:\[[a-z]\]\s*)?\{((?:[^{}]|\{[^{}]*\})*)\}([\s\S]*)$/;
const rules = /\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g;
const words = /\\(text|textbf|textit|textrm|mathrm|mathbf)\s*\{([^{}]*)\}/g;

function splitAt(source: string, mark: RegExp): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  let at = 0;
  while (at < source.length) {
    mark.lastIndex = at;
    const found = depth === 0 ? mark.exec(source) : null;
    if (found) {
      parts.push(source.slice(from, at));
      at += found[0].length;
      from = at;
      continue;
    }
    if (source[at] === "\\") {
      at += 2;
      continue;
    }
    if (source[at] === "{") depth += 1;
    if (source[at] === "}") depth -= 1;
    at += 1;
  }
  parts.push(source.slice(from));
  return parts;
}

const clean = (text: string) =>
  text.replace(/\\([%&#$_{}])/g, "$1").replace(/\s+/g, " ");

function readCell(source: string): readonly Inline[] {
  const cell = source.trim();
  if (!cell) return [];
  if (/[\\^_{}]/.test(cell.replace(words, "")))
    return [{ kind: "math", tex: cell, display: false }];
  const parts: Inline[] = [];
  const put = (text: string, heavy = false) => {
    if (!text) return;
    const node = { kind: "text", text } as const;
    parts.push(heavy ? { kind: "strong", children: [node] } : node);
  };
  let from = 0;
  for (const found of cell.matchAll(words)) {
    put(clean(cell.slice(from, found.index)));
    put(clean(found[2]), found[1] === "textbf" || found[1] === "mathbf");
    from = found.index + found[0].length;
  }
  put(clean(cell.slice(from)));
  return parts;
}

export function readMathTable(tex: string, closed: boolean): MathTable | null {
  const found = shape.exec(tex.trim());
  if (!found) return null;
  const [, name, columns, rest] = found;
  const end = rest.lastIndexOf(`\\end{${name}}`);
  if (closed && end < 0) return null;
  const body = (end < 0 ? rest : rest.slice(0, end)).replace(rules, " ");
  if (/\\(?:begin|end|multicolumn|multirow)\{/.test(body)) return null;
  const lines = splitAt(body, /\\\\(?:\s*\[[^\]]*\])?/y);
  const cells = (end < 0 ? lines.slice(0, -1) : lines)
    .filter((line) => line.trim())
    .map((line) => splitAt(line, /&/y));
  const width = Math.max(0, ...cells.map((row) => row.length));
  const all = cells.flat().filter((cell) => cell.trim());
  const worded = all.filter((cell) => /\\text(?:bf|it|rm)?\s*\{/.test(cell));
  if (width < 2 || cells.length < 2 || worded.length * 2 < all.length)
    return null;
  const align = [
    ...columns.replace(/[@!>]\{[^}]*\}|\{[^}]*\}/g, "").matchAll(/[lcrp]/g),
  ].map(([way]): Align => {
    if (way === "c") return "center";
    return way === "r" ? "right" : null;
  });
  return {
    align: Array.from({ length: width }, (_, at) => align[at] ?? null),
    rows: cells.map((row) =>
      Array.from({ length: width }, (_, at) => readCell(row[at] ?? "")),
    ),
  };
}
