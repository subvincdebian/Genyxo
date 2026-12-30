import type { Level } from "./difficulty";
import { providerOf } from "./providers";

export type Preference = "economy" | "balanced" | "quality";
export type Effort = "minimal" | "low" | "medium" | "high";

const EFFORTS: Record<Preference, Record<Level, Effort>> = {
  economy: { easy: "minimal", medium: "low", hard: "low" },
  balanced: { easy: "minimal", medium: "low", hard: "medium" },
  quality: { easy: "low", medium: "medium", hard: "high" },
};

export function effortOf(
  level: Level,
  preference: Preference | undefined,
): Effort | undefined {
  if (preference) return EFFORTS[preference][level];
  return level === "easy" ? "low" : undefined;
}

export function geminiThinking(model: string, effort: Effort | undefined) {
  if (/^gemma-/.test(model)) return { includeThoughts: true };
  if (!/^gemini-(2\.5|3)/.test(model)) return undefined;
  if (!effort || !model.startsWith("gemini-3"))
    return { includeThoughts: true };
  const level =
    effort === "minimal" && model.startsWith("gemini-3.8") ? "low" : effort;
  return { includeThoughts: true, thinkingLevel: level };
}

export function openAiThinking(
  model: string,
  effort: Effort | undefined,
): Record<string, unknown> {
  if (!effort) return {};
  const level = effort === "minimal" ? "low" : effort;
  if (model.startsWith("groq/openai/gpt-oss"))
    return { reasoning_effort: level };
  if (providerOf(model) === "openrouter" && !model.endsWith(":free"))
    return { reasoning: { effort: level } };
  return {};
}
