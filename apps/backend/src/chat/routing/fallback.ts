import { HttpException } from "@nestjs/common";
import { labelOf, type RouteDecision } from "./model-router";
import { isResting } from "./model-health";
import { seesImages, usesTools } from "./providers";

/**
 * Reserve models: when a provider fails before the first word of an answer
 * (an outage, a quota, a removed model, a timeout or an empty reply), the turn
 * moves on to the next model in the chain instead of showing an error.
 *
 * Gemini is free on our key and answers most things well; Groq and
 * OpenRouter's free models run elsewhere, so one outage never takes all down.
 */
/**
 * Every free text model, smartest first. A failed model hands the turn to the
 * next one here that has not failed yet, so a medium question never lands on
 * a weak model while a stronger one still has quota. Providers alternate
 * near the top, so one provider's outage costs a single step.
 */
export const QUALITY = [
  "google/gemini-3.8-flash",
  "groq/openai/gpt-oss-120b",
  "google/gemini-3.6-flash",
  "z-ai/glm-5.3:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "google/gemini-3-flash-preview",
  "prime-intellect/intellect-4:free",
  "groq/qwen/qwen3.8-27b",
  "nvidia/nemotron-3.5-super-vl:free",
  "particle-ai/particle-1:free",
  "google/gemini-3.5-flash-lite",
  "google/gemma-4-31b-it",
  "google/gemini-3.1-flash-lite",
  "google/gemma-4-26b-a4b-it",
  "groq/openai/gpt-oss-20b",
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  // NVIDIA NIM: strong but its free queue answers in 30 s to 3 min, so it
  // only steps in once the fast providers are out.
  "nim/moonshotai/kimi-k3.1-pro",
  "nim/stepfun-ai/step-5-preview",
  "nim/minimaxai/minimax-m3.1-flash",
  "nim/z-ai/glm-5.3-flash",
  "nim/qwen/qwen4-35b-a3b",
  "nim/nvidia/nemotron-3-ultra-550b-a55b",
  "nim/nvidia/nemotron-3.5-super-vl-120b-a12b",
  "openrouter/free",
  // Cloudflare last: its small daily allowance is kept for images.
  "cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "cf/openai/gpt-oss-120b",
  "cf/mistralai/mistral-small-3.1-24b-instruct",
  "cf/meta/llama-4-scout-17b-16e-instruct",
  "cf/qwen/qwen2.5-coder-32b-instruct",
  "cf/ibm-granite/granite-4.0-h-micro",
];

/** The smartest free model that can look at images, for turns with pictures. */
export function bestVisionModel(exclude: Set<string> = new Set()) {
  const sees = QUALITY.filter(
    (model) => seesImages(model) && !exclude.has(model),
  );
  return sees.find((model) => !isResting(model)) ?? sees[0];
}

export function bestFileModel() {
  const reads = QUALITY.filter((model) => /^google\/gemini-3/.test(model));
  return reads.find((model) => !isResting(model)) ?? reads[0];
}

export class EmptyReplyError extends Error {
  constructor(model: string) {
    super(`${model} returned an empty reply`);
    this.name = "EmptyReplyError";
  }
}

export const isRejectedRequest = (error: unknown) =>
  [400, 409, 422].includes(
    Number((error as { status?: number } | null)?.status),
  );

export async function firstReply<T>(options: {
  preferred?: (string | undefined)[];
  total: number;
  each: number;
  ask: (model: string, signal: AbortSignal) => Promise<T | null>;
  onFailure: (model: string, message: string) => void;
}): Promise<{ model: string; reply: T } | null> {
  const total = AbortSignal.timeout(options.total);
  const models = new Set(
    [...(options.preferred ?? []), ...QUALITY].filter(
      (model): model is string => Boolean(model),
    ),
  );
  const ready = [...models].filter((model) => !isResting(model));
  const resting = [...models].filter((model) => isResting(model));
  for (const model of [...ready, ...resting]) {
    if (total.aborted) break;
    try {
      const reply = await options.ask(
        model,
        AbortSignal.any([total, AbortSignal.timeout(options.each)]),
      );
      if (reply) return { model, reply };
      options.onFailure(model, "no usable answer");
    } catch (error) {
      options.onFailure(
        model,
        error instanceof Error ? error.message : "unknown",
      );
    }
  }
  return null;
}

export function canAskAnother(error: unknown) {
  if (!error || error instanceof HttpException) return false;
  return (error as { name?: string }).name !== "AbortError";
}

/**
 * The next model to try after `failed`: the smartest model in QUALITY that
 * has not failed in this turn (and can read the attachments, if any). A
 * paid or unlisted model that fails starts from the top of the ranking.
 * Image and video models have no text reserve.
 */
export function nextReserve(
  failed: string,
  tried: Set<string>,
  options: {
    needsVision?: boolean;
    needsTools?: boolean;
    needsFiles?: boolean;
  } = {},
) {
  if (/dall-e|kling|imagen|veo|flux|leonardo|-image/i.test(failed)) return null;
  const eligible = (model: string) =>
    model !== failed &&
    !tried.has(model) &&
    (!options.needsVision || seesImages(model)) &&
    (!options.needsTools || usesTools(model)) &&
    (!options.needsFiles || /^google\/gemini-3/.test(model));
  const left = QUALITY.filter(eligible);
  return left.find((model) => !isResting(model)) ?? left[0] ?? null;
}

/** The quiet route line above the answer: who answered and why. */
export function reserveRoute(
  original: string,
  reserve: string,
  cost: number,
  originalCost: number,
  route?: RouteDecision,
  reason?: string,
): RouteDecision {
  const label = labelOf(reserve);
  const from = route?.label || labelOf(original);
  return {
    ...(route || {
      category: "general",
      categoryLabel: "Chat",
      preference: "balanced",
      search: false,
      signals: [],
      alternatives: [],
    }),
    model: reserve,
    label,
    cost,
    reason:
      reason ||
      `${from} is not responding right now, so ${label} answered instead. You can ask ${from} again from here.`,
    signals: [
      ...(route?.signals || []).slice(0, 3),
      "reserve: provider unavailable",
    ],
    alternatives: [
      { model: original, label: from, cost: originalCost },
      ...(route?.alternatives || []).filter(
        (option) => option.model !== reserve && option.model !== original,
      ),
    ].slice(0, 3),
  };
}
