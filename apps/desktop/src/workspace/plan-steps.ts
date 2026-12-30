import type { Message } from "./chat-state.ts";
import { isRow } from "./values.ts";

const FENCE =
  /^ {0,3}(`{3,})genyxo-plan[^\n]*\n([\s\S]*?)(?:\n {0,3}\1[ \t]*$|$(?![\s\S]))/gm;
const MAX = 12;

const clean = (steps: readonly unknown[]) =>
  steps
    .filter((step): step is string => typeof step === "string")
    .map((step) => step.replace(/\s+/g, " ").trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, MAX);

export function readPlanSteps(body: string): readonly string[] {
  try {
    const value: unknown = JSON.parse(body);
    return isRow(value) && Array.isArray(value.steps) ? clean(value.steps) : [];
  } catch {
    const list = /"steps"\s*:\s*\[([\s\S]*)/.exec(body)?.[1] ?? "";
    return clean(
      [...list.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(([item]) => {
        try {
          return JSON.parse(item) as unknown;
        } catch {
          return "";
        }
      }),
    );
  }
}

const bodies = (text: string) =>
  text.includes("genyxo-plan")
    ? [...text.replace(/\r\n?/g, "\n").matchAll(FENCE)].map((found) => found[2])
    : [];

export const planOf = (text: string): readonly string[] =>
  bodies(text)
    .map(readPlanSteps)
    .filter((steps) => steps.length > 0)
    .at(-1) ?? [];

function doneOf(text: string): number {
  let done = -1;
  for (const body of bodies(text))
    try {
      const value: unknown = JSON.parse(body);
      if (isRow(value) && Number.isInteger(value.done))
        done = Math.max(done, Number(value.done));
    } catch {
      continue;
    }
  return done;
}

export const withoutProgress = (text: string) =>
  text.includes("genyxo-plan")
    ? text.replace(FENCE, (block, _marks: string, body: string) =>
        /"steps"/.test(body) ? block : "",
      )
    : text;

export const planAsList = (text: string) =>
  text.includes("genyxo-plan")
    ? text.replace(FENCE, (_block, _marks: string, body: string) =>
        readPlanSteps(body)
          .map((step, index) => `${index + 1}. ${step}`)
          .join("\n"),
      )
    : text;

export type PlanWork = Readonly<{ steps: string; done: number }>;
type Block = Readonly<{
  kind: string;
  message: Message;
  earlier?: readonly Message[];
}>;

export function planWork(turns: readonly Block[]): Readonly<{
  work: ReadonlyMap<string, PlanWork>;
  moved: ReadonlySet<string>;
}> {
  const work = new Map<string, PlanWork>();
  const moved = new Set<string>();
  let offer: Readonly<{ key: string; steps: string }> | null = null;
  for (const { kind, message, earlier = [] } of turns) {
    if (kind !== "answer") continue;
    const reached = Math.max(
      ...[...earlier, message].map(({ text }) => doneOf(text)),
    );
    if (offer && reached >= 0) {
      moved.add(offer.key);
      work.set(message.key, { steps: offer.steps, done: reached });
    }
    const steps = planOf(message.text);
    if (steps.length)
      offer = { key: message.key, steps: JSON.stringify({ steps }) };
  }
  return { work, moved };
}
