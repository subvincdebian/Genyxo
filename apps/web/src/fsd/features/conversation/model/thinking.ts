// Models that think out loud (<think>…</think> before the answer) keep that
// out of the answer: it goes to the answer's "How it got there" panel.

const THINK = /^\s*<(think|thinking|reasoning)>([\s\S]*?)(<\/\1>|$)/i;

/** The answer without a leading thinking block, and that block's text. */
export function splitThinking(markdown: string): { answer: string; thinking: string; open: boolean } {
  const match = THINK.exec(markdown);
  if (!match) return { answer: markdown, thinking: "", open: false };
  return { answer: markdown.slice(match[0].length).replace(/^\s+/, ""), thinking: match[2].trim(), open: !match[3] };
}

export type ReasoningStep = { title: string; ms: number | null };
export type Reasoning = {
  steps: ReasoningStep[];
  thoughts: string;
  firstTokenMs: number | null;
  totalMs: number | null;
  /** Still being written. */
  live: boolean;
  /** performance.now() when the turn started here, for the live timer. */
  startedAt: number | null;
};

/** Steps every answer goes through: kept for timing, not listed. */
export const ROUTINE_STEPS = new Set(["Preparing attachments", "Loading conversation context", "Generating response", "Response saved", "Writing the answer"]);

/** A saved reasoning record (meta.reasoning), or the older list of step names. */
export function reasoningFromHistory(meta: unknown, activity: unknown): Reasoning | null {
  const saved = (meta as { reasoning?: { steps?: { title: string; ms: number }[]; thoughts?: string; firstTokenMs?: number; totalMs?: number } } | null)?.reasoning;
  if (saved && Array.isArray(saved.steps))
    return {
      steps: saved.steps.map((step) => ({ title: String(step.title), ms: Number.isFinite(step.ms) ? step.ms : null })),
      thoughts: saved.thoughts || "",
      firstTokenMs: saved.firstTokenMs ?? null,
      totalMs: saved.totalMs ?? null,
      live: false,
      startedAt: null,
    };
  if (Array.isArray(activity) && activity.some((step) => typeof step === "string" && !ROUTINE_STEPS.has(step)))
    return { steps: activity.filter((step): step is string => typeof step === "string").map((title) => ({ title, ms: null })), thoughts: "", firstTokenMs: null, totalMs: null, live: false, startedAt: null };
  return null;
}
