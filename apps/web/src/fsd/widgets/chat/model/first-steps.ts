import { topics, type Topic } from "./first-steps-copy";

export type FirstSteps = Readonly<{
  step: "ask" | "examples" | "closed";
  topic: Topic | null;
}>;
export const LONGEST_ABOUT = 300;
const key = (userId: number) => `genyxo:first-steps:${userId}`;
const fresh: FirstSteps = { step: "ask", topic: null };

export function readFirstSteps(userId: number): FirstSteps {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(userId)) ?? "null");
    if (typeof value !== "object" || value === null) return fresh;
    const row = value as Partial<Record<keyof FirstSteps, unknown>>;
    return {
      step: row.step === "examples" || row.step === "closed" ? row.step : "ask",
      topic: topics.find((topic) => topic === row.topic) ?? null,
    };
  } catch {
    return fresh;
  }
}

export function saveFirstSteps(userId: number, value: FirstSteps) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(value));
  } catch {
    return;
  }
}

export const pickExamples = (
  all: Readonly<Record<Topic, readonly string[]>>,
  topic: Topic | null,
): readonly string[] =>
  topic ? all[topic] : [all.writing[0], all.work[0], all.study[0]];
