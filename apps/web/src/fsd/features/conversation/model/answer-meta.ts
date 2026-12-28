export type RouteAlternative = { model: string; label: string; cost: number };
export type AnswerRoute = {
  model: string;
  label: string;
  category: string;
  categoryLabel: string;
  reason: string;
  signals: string[];
  cost: number;
  preference: "economy" | "balanced" | "quality";
  search: boolean;
  downgradedFrom?: RouteAlternative;
  shortfall?: number;
  alternatives: RouteAlternative[];
};

export type PlanStep = { title: string; status: "pending" | "active" | "done" | "skipped" | "blocked"; note?: string };

export type AnswerRating = "like" | "dislike";

export type Revision = {
  status: "working" | "done" | "failed";
  label: string;
  selection: string;
  before?: string;
  after?: string;
  canUndo?: boolean;
  error?: string;
};

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function readRoute(value: unknown): AnswerRoute | undefined {
  if (!record(value) || typeof value.model !== "string" || typeof value.label !== "string") return undefined;
  return {
    ...(value as AnswerRoute),
    reason: typeof value.reason === "string" ? value.reason : "",
    cost: typeof value.cost === "number" ? value.cost : 0,
    alternatives: Array.isArray(value.alternatives) ? (value.alternatives as RouteAlternative[]) : [],
  };
}

export function readPlan(value: unknown): PlanStep[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const steps = value.filter((step): step is PlanStep => record(step) && typeof step.title === "string" && typeof step.status === "string");
  return steps.length ? steps : undefined;
}

export function readSources(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const sources = [...new Set(value.filter((item): item is string => typeof item === "string" && item.trim().length > 0))];
  return sources.length ? sources : undefined;
}
