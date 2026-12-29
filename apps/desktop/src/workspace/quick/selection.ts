import { isRow, text } from "../values.ts";

export const textActions = [
  "improve",
  "fix",
  "shorten",
  "translate",
  "explain",
  "custom",
] as const;
export type TextAction = (typeof textActions)[number];
export const selectionProblems = [
  "none",
  "secret",
  "access",
  "held",
  "long",
] as const;
export type SelectionProblem = (typeof selectionProblems)[number];
export type Selection = Readonly<{
  text: string;
  problem: SelectionProblem | null;
  above: boolean;
}>;

export function readSelection(value: unknown): Selection {
  const row = isRow(value) ? value : {};
  const words = text(row.text);
  return {
    text: words,
    problem:
      selectionProblems.find((name) => name === row.problem) ??
      (words.trim() ? null : "none"),
    above: row.above === true,
  };
}

export function withEdges(original: string, changed: string): string {
  const lead = /^\s*/.exec(original)?.[0] ?? "";
  const tail = /\s*$/.exec(original)?.[0] ?? "";
  return `${lead}${changed.trim()}${tail}`;
}
