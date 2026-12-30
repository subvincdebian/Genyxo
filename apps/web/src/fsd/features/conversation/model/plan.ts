const FENCE = /```genyxo-plan[^\n]*\n([\s\S]*?)(?:\n```|$)/g;

export function readPlanSteps(source: string): string[] {
  let steps: unknown;
  try {
    steps = (JSON.parse(source) as { steps?: unknown } | null)?.steps;
  } catch {
    const list = /"steps"\s*:\s*\[([\s\S]*)/.exec(source)?.[1] ?? "";
    steps = [...list.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(([item]) => {
      try {
        return JSON.parse(item) as unknown;
      } catch {
        return "";
      }
    });
  }
  if (!Array.isArray(steps)) return [];
  return steps
    .filter((step): step is string => typeof step === "string")
    .map((step) => step.replace(/\s+/g, " ").trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 12);
}

export const offersPlan = (text: string) => lastPlan(text).length > 0;

export const planAsList = (text: string) =>
  text.replace(FENCE, (_block, source: string) =>
    readPlanSteps(source)
      .map((step, index) => `${index + 1}. ${step}`)
      .join("\n"),
  );

export const donePlanSteps = (text: string) => {
  let done = -1;
  if (text.includes("```genyxo-plan"))
    for (const [, source] of text.matchAll(FENCE)) {
      const found = /^\s*\{\s*"done"\s*:\s*(\d+)\s*\}\s*$/.exec(source);
      if (found) done = Math.max(done, Number(found[1]));
    }
  return done;
};

export const lastPlan = (text: string) => (text.includes("```genyxo-plan") ? ([...text.matchAll(FENCE)].map(([, source]) => readPlanSteps(source)).findLast((steps) => steps.length > 0) ?? []) : []);
