import { isRow } from "./values.ts";

export const topics = ["writing", "work", "code", "study", "images"] as const;
export type Topic = (typeof topics)[number];
export type Welcome = Readonly<{
  step: "ask" | "examples" | "closed";
  topic: Topic | null;
}>;
export const freshWelcome: Welcome = { step: "ask", topic: null };
export const welcomeKey = "genyxo.desktop.welcome.v1";

export function readWelcome(raw: string | null): Welcome {
  try {
    const row: unknown = JSON.parse(raw ?? "null");
    if (!isRow(row)) return freshWelcome;
    return {
      step: row.step === "examples" || row.step === "closed" ? row.step : "ask",
      topic: topics.find((topic) => topic === row.topic) ?? null,
    };
  } catch {
    return freshWelcome;
  }
}

export function pickExamples<T>(
  all: Readonly<Record<Topic, readonly T[]>>,
  topic: Topic | null,
): readonly T[] {
  return topic
    ? all[topic]
    : [all.writing[0], all.work[0], all.study[0]].filter(
        (item) => item !== undefined,
      );
}

export const LONGEST_ABOUT = 300;
export const instructionsOf = (lines: readonly string[]) =>
  lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
