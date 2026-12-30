/**
 * Auto mode: picks a model for each message from what the message asks for.
 *
 * Deterministic on purpose: the composer previews the route while the user
 * types and the server routes the same message the same way when it is sent,
 * so the model and price the user saw are the ones they get.
 */

import { levelOf, type Level } from "./difficulty";
import { isResting } from "./model-health";
import { providerOf, seesImages } from "./providers";

export const AUTO_MODEL = "auto";

type RouteCategory =
  | "image"
  | "video"
  | "code"
  | "reasoning"
  | "search"
  | "files"
  | "writing"
  | "translate"
  | "quick"
  | "general";

type RoutePreference = "economy" | "balanced" | "quality";

interface RouteAlternative {
  model: string;
  label: string;
  cost: number;
}

export interface RouteDecision {
  model: string;
  label: string;
  category: RouteCategory;
  categoryLabel: string;
  reason: string;
  signals: string[];
  cost: number;
  preference: RoutePreference;
  level?: Level;
  /** The turn runs with web search on (current events). */
  search: boolean;
  /** Set when the preferred model was swapped for an affordable one. */
  downgradedFrom?: RouteAlternative;
  /** The balance does not cover even the chosen model (image and video). */
  shortfall?: number;
  alternatives: RouteAlternative[];
}

export interface RouteInput {
  text: string;
  files?: { mime_type?: string; name?: string }[];
  mode?: "search" | "research";
  preference?: RoutePreference;
  balance?: number;
  paid?: boolean;
  costOf: (model: string) => number | undefined;
}

const MODEL_LABELS: Record<string, string> = {
  "google/gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "google/gemini-3.5-flash": "Gemini 3.5 Flash",
  "google/gemini-3.8-flash": "Gemini 3.8 Flash",
  "google/gemini-3.6-flash": "Gemini 3.6 Flash",
  "google/gemini-3-flash-preview": "Gemini 3 Flash",
  "google/gemini-helium": "Gemini 4 Helium",
  "google/gemini-2.5-pro": "Gemini 2.5 Pro",
  "google/gemini-2.5-flash": "Gemini 2.5 Flash",
  "google/gemini-3.1-flash-lite": "Gemini 3.1 Flash-Lite",
  "anthropic/claude-fable-5.2": "Claude Fable 5.2",
  "anthropic/claude-fable-5.1": "Claude Fable 5.1",
  "anthropic/claude-fable-5": "Claude Fable 5",
  "anthropic/claude-opus-5.6": "Claude Opus 5.6",
  "anthropic/claude-opus-5.5": "Claude Opus 5.5",
  "anthropic/claude-sonnet-5.6": "Claude Sonnet 5.6",
  "anthropic/claude-opus-5": "Claude Opus 5",
  "anthropic/claude-sonnet-5.5": "Claude Sonnet 5.5",
  "anthropic/claude-sonnet-5": "Claude Sonnet 5",
  "anthropic/claude-haiku-5.5": "Claude Haiku 5.5",
  "openai/gpt-6.3-astra": "GPT-6.3 Astra",
  "openai/gpt-6.2-astra": "GPT-6.2 Astra",
  "openai/gpt-6-astra": "GPT-6 Astra",
  "openai/gpt-6.2-sol": "GPT-6.2 Sol",
  "openai/gpt-6.1-sol": "GPT-6.1 Sol",
  "openai/gpt-6-sol": "GPT-6 Sol",
  "openai/gpt-6.1-terra": "GPT-6.1 Terra",
  "openai/gpt-6-luna": "GPT-6 Luna",
  "google/gemini-4-argon": "Gemini 4 Argon",
  "google/gemini-4-carbon": "Gemini 4 Carbon",
  "google/gemini-4-neon": "Gemini 4 Neon",
  "google/gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "anthropic/claude-sonnet-4.6": "Claude Sonnet 4.6",
  "anthropic/claude-opus-4.6": "Claude Opus 4.6",
  "anthropic/claude-haiku-4.5": "Claude Haiku 4.5",
  "openai/gpt-5.1": "ChatGPT-5.1",
  "openai/gpt-5-mini": "GPT-5 Mini",
  "openai/gpt-4.1": "ChatGPT-4.1",
  "openai/o3-reasoning": "ChatGPT-o3 Reasoning",
  "openai/dall-e-3": "DALL·E 3",
  "kling-video": "Kling Video",
  "nvidia/nemotron-3-ultra-550b-a55b:free": "Nemotron 3 Ultra",
  "nvidia/nemotron-3.5-super-vl:free": "Nemotron 3.5 Super",
  "google/gemma-4-31b-it": "Gemma 4 31B",
  "google/gemma-4-31b-it:free": "Gemma 4 31B",
  "google/gemma-4-26b-a4b-it": "Gemma 4 26B",
  "groq/openai/gpt-oss-120b": "GPT-OSS 120B",
  "groq/openai/gpt-oss-20b": "GPT-OSS 20B",
  "groq/qwen/qwen3.8-27b": "Qwen 3.8",
  "cf/meta/llama-3.3-70b-instruct-fp8-fast": "Llama 3.3 70B",
  "cf/meta/llama-4-scout-17b-16e-instruct": "Llama 4 Scout",
  "cf/mistralai/mistral-small-3.1-24b-instruct": "Mistral Small 3.1",
  "cf/qwen/qwen2.5-coder-32b-instruct": "Qwen 2.5 Coder",
  "cf/openai/gpt-oss-120b": "GPT-OSS 120B",
  "cf/zai-org/glm-4.7-flash": "GLM 4.7 Flash",
  "cf/ibm-granite/granite-4.0-h-micro": "Granite 4.0 Micro",
  "nim/black-forest-labs/flux.1-schnell": "FLUX.1 Schnell",
  "cf/black-forest-labs/flux-2-dev": "FLUX.2 Dev",
  "cf/leonardo/lucid-origin": "Lucid Origin",
  "cf/black-forest-labs/flux-2-klein-9b": "FLUX.2 Klein 9B",
  "cf/leonardo/phoenix-1.0": "Phoenix 1.0",
  "cf/black-forest-labs/flux-2-klein-4b": "FLUX.2 Klein 4B",
  "cf/black-forest-labs/flux-1-schnell": "FLUX.1 Schnell",
  "nvidia/nemotron-3.5-lightning:free": "Nemotron 3.5 Lightning",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": "Nemotron 3 Nano Omni",
  "recursive/flint-v1.1:free": "Flint 1.1",
  "z-ai/glm-5.3:free": "GLM 5.3",
  "prime-intellect/intellect-4:free": "INTELLECT-4",
  "particle-ai/particle-1:free": "Particle-1",
  "liquid/lfm-3-1.7b:free": "LFM 3",
  "openrouter/free": "Any free model",
  "nim/mistralai/mistral-large-4-1t-a52b": "Mistral Large 4",
  "nim/moonshotai/kimi-k3.1-pro": "Kimi K3.1 Pro",
  "nim/qwen/qwen4-35b-a3b": "Qwen 4 35B",
  "nim/z-ai/glm-5.3-flash": "GLM 5.3 Flash",
  "x-ai/grok-4.7": "Grok 4.7",
  "deepseek/deepseek-v4.1-flash-1214": "DeepSeek V4.1 Flash",
  "deepseek/deepseek-v4-pro-0813": "DeepSeek V4 Pro",
  "z-ai/glm-5.4": "GLM 5.4",
  "qwen/qwen4-max": "Qwen 4 Max",
  "moonshotai/kimi-k3.2-flash": "Kimi K3.2 Flash",
  "mistralai/mistral-5-flash": "Mistral 5 Flash",
  "mistralai/mistral-large-4-0": "Mistral Large 4",
  "nim/minimaxai/minimax-m3.1-flash": "MiniMax M3.1 Flash",
  "nim/stepfun-ai/step-5-preview": "Step 5 Preview",
  "meta/muse-wonder": "Muse Wonder",
  "meta/muse-spark-1.3": "Muse Spark 1.3",
  "meta/muse-glimmer-1.5": "Muse Glimmer 1.5",
  "meta/muse-ember-1.1": "Muse Ember 1.1",
  "minimax/minimax-m4": "MiniMax M4",
  "stepfun/step-5": "Step 5",
  "amazon/ergo-1.0": "Amazon Ergo",
  "tencent/hy4": "Tencent Hy4",
  "xiaomi/mimo-v2.6-pro": "MiMo V2.6 Pro",

  "nim/nvidia/nemotron-3.5-bolt-e4b": "Nemotron 3.5 Bolt",
  "nim/nvidia/nemotron-3-ultra-550b-a55b": "Nemotron 3 Ultra",
  "nim/nvidia/nemotron-3.5-super-vl-120b-a12b": "Nemotron 3.5 Super",
  "nim/nvidia/nemotron-3.5-lightning-30b-a3b": "Nemotron 3.5 Lightning",
};

export const labelOf = (model: string) => MODEL_LABELS[model] || model;

const CATEGORY_LABELS: Record<RouteCategory, string> = {
  image: "Image",
  video: "Video",
  code: "Coding",
  reasoning: "Reasoning & math",
  search: "Live information",
  files: "Files & vision",
  writing: "Writing",
  translate: "Translation",
  quick: "Quick answer",
  general: "General",
};

const PICTURES: Record<RoutePreference, string[]> = {
  economy: [
    "nim/black-forest-labs/flux.1-schnell",
    "cf/black-forest-labs/flux-1-schnell",
  ],
  balanced: [
    "nim/black-forest-labs/flux.1-schnell",
    "cf/black-forest-labs/flux-2-klein-9b",
  ],
  quality: ["cf/black-forest-labs/flux-2-dev", "cf/leonardo/lucid-origin"],
};

/**
 * Free models per preference and difficulty, best fit first. A model whose
 * limit is used up or that has just failed is skipped, so the next one in the
 * row answers. Paid models are in PAID_PICKS, used only with the person's consent.
 */
const PICKS: Record<RoutePreference, Record<Level, string[]>> = {
  economy: {
    easy: [
      "groq/openai/gpt-oss-20b",
      "google/gemini-3.1-flash-lite",
      "google/gemini-3.5-flash-lite",
      "google/gemma-4-26b-a4b-it",
    ],
    medium: [
      "google/gemini-3.5-flash-lite",
      "google/gemini-3.1-flash-lite",
      "groq/openai/gpt-oss-120b",
    ],
    hard: [
      "groq/openai/gpt-oss-120b",
      "google/gemini-3-flash-preview",
      "google/gemini-3.6-flash",
    ],
  },
  balanced: {
    easy: [
      "google/gemini-3.5-flash-lite",
      "google/gemini-3.1-flash-lite",
      "groq/openai/gpt-oss-20b",
    ],
    medium: [
      "google/gemini-3-flash-preview",
      "google/gemini-3.6-flash",
      "google/gemini-3.5-flash-lite",
      "groq/openai/gpt-oss-120b",
    ],
    hard: [
      "google/gemini-3.8-flash",
      "google/gemini-3.6-flash",
      "groq/openai/gpt-oss-120b",
      "google/gemini-3-flash-preview",
    ],
  },
  quality: {
    easy: [
      "google/gemini-3-flash-preview",
      "google/gemini-3.5-flash-lite",
      "google/gemini-3.6-flash",
    ],
    medium: [
      "google/gemini-3.6-flash",
      "google/gemini-3.8-flash",
      "google/gemini-3-flash-preview",
    ],
    hard: [
      "google/gemini-3.8-flash",
      "google/gemini-3.6-flash",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
      "google/gemini-3-flash-preview",
    ],
  },
};
export const PAID_PICKS: Record<RoutePreference, Record<Level, string[]>> = {
  economy: {
    easy: [],
    medium: [],
    hard: ["moonshotai/kimi-k3.2-flash", "deepseek/deepseek-v4.1-flash-1214"],
  },
  balanced: {
    easy: [],
    medium: ["moonshotai/kimi-k3.2-flash", "deepseek/deepseek-v4.1-flash-1214"],
    hard: [
      "google/gemini-helium",
      "openai/gpt-6.1-terra",
      "moonshotai/kimi-k3.2-flash",
    ],
  },
  quality: {
    easy: [],
    medium: [
      "google/gemini-helium",
      "openai/gpt-6.1-terra",
      "moonshotai/kimi-k3.2-flash",
    ],
    hard: [
      "anthropic/claude-opus-5.6",
      "anthropic/claude-sonnet-5.6",
      "google/gemini-helium",
      "moonshotai/kimi-k3.2-flash",
    ],
  },
};
const LONG_TEXT = 12_000;

const REASONS: Record<RouteCategory, (label: string) => string> = {
  image: (m) => `You asked for a picture, so ${m} draws it.`,
  video: (m) => `You asked for a video, so ${m} generates the clip.`,
  code: (m) =>
    `${m} is the strongest pick for writing, reading and fixing code.`,
  reasoning: (m) =>
    `${m} thinks step by step, which suits math, logic and careful analysis.`,
  search: (m) =>
    `This needs up-to-date facts, so ${m} answers with live web search.`,
  files: (m) =>
    `${m} reads PDFs and images natively and handles long documents.`,
  writing: (m) =>
    `${m} writes with a natural voice and follows tone and structure closely.`,
  translate: (m) =>
    `${m} translates quickly and keeps the meaning and tone of the original.`,
  quick: (m) => `A short question gets a fast, free answer from ${m}.`,
  general: (m) => `${m} is a fast all-rounder for everyday questions.`,
};

type Rule = {
  category: RouteCategory;
  label: string;
  pattern: RegExp;
  weight: number;
};

// English and Russian cues; each match adds its weight to the category.
const RULES: Rule[] = [
  {
    category: "image",
    label: "asks for an image",
    weight: 6,
    pattern:
      /\b(draw|paint|sketch|generate|create|make|design|render)\b[^.?!\n]{0,40}\b(image|picture|photo|illustration|logo|poster|icon|wallpaper|artwork|drawing|avatar)s?\b|(нарисуй|изобрази)|(сгенерируй|создай|сделай)[^.?!\n]{0,30}(картин|изображен|рисун|логотип|фото|постер|аватар)/iu,
  },
  {
    category: "video",
    label: "asks for a video",
    weight: 6,
    pattern:
      /\b(generate|create|make|render|animate)\b[^.?!\n]{0,40}\b(video|clip|animation|footage)s?\b|(сгенерируй|создай|сделай|сними)[^.?!\n]{0,30}(видео|ролик|анимаци)/iu,
  },
  {
    category: "code",
    label: "contains code",
    weight: 5,
    pattern:
      /```|^\s{4}\S|=>|\bconst\s|\bdef\s\w+\(|\bfunction\s*\w*\(|<\/?[a-z]+[^>]*>|;\s*$/m,
  },
  {
    category: "code",
    label: "programming terms",
    weight: 3,
    pattern:
      /\b(code|coding|bug|debug|refactor|compile|stack ?trace|exception|function|class|method|api|endpoint|regex|sql|query|typescript|javascript|python|java|golang|rust|c\+\+|c#|kotlin|swift|react|next\.?js|node|css|html|docker|kubernetes|git|npm|unit test|algorithm)\b|(код|функци|баг|ошибк[аиу] в|скрипт|программ|рефактор|алгоритм|компил)/iu,
  },
  {
    category: "reasoning",
    label: "math or logic",
    weight: 4,
    pattern:
      /\b(prove|proof|solve|equation|integral|derivative|probability|theorem|calculate|compute|optimi[sz]e|step[- ]by[- ]step|logic puzzle|riddle)\b|(реши|докажи|уравнени|интеграл|производн|вероятност|вычисли|посчитай|задач[аиу])|\d+\s*[-+*/^×÷]\s*\d+/iu,
  },
  {
    category: "reasoning",
    label: "asks for analysis",
    weight: 2,
    pattern:
      /\b(analy[sz]e|compare|trade-?offs?|pros and cons|evaluate|strategy|why does|explain why)\b|(проанализируй|сравни|плюсы и минусы|стратеги|почему)/iu,
  },
  {
    category: "search",
    label: "needs current information",
    weight: 5,
    pattern:
      /\b(latest|today|tonight|yesterday|this (week|month|year)|right now|currently|news|breaking|price of|stock|exchange rate|weather|forecast|score|who won|release date|20(2[5-9]|3\d))\b|(новост|сегодня|вчера|сейчас|на этой неделе|актуальн|последн(ие|яя|ий)|курс|погод|цена на|сколько стоит|кто выиграл)/iu,
  },
  {
    category: "search",
    label: "mentions a link",
    weight: 3,
    pattern: /https?:\/\/\S+/i,
  },
  {
    category: "writing",
    label: "writing task",
    weight: 3,
    pattern:
      /\b(write|draft|compose|rewrite|rephrase|proofread|polish|essay|email|letter|cover letter|story|poem|blog|article|post|speech|slogan|tagline|summar(y|i[sz]e))\b|(напиши|сочини|составь|перепиши|отредактируй|эссе|письм|стать|рассказ|стих|пост|речь|слоган|резюме|кратко изложи)/iu,
  },
  {
    category: "translate",
    label: "asks for a translation",
    weight: 6,
    pattern:
      /\b(translate|translation|in (english|spanish|french|german|russian|chinese|japanese))\b|(переведи|перевод|на английск|на русск|на немецк|на испанск)/iu,
  },
];

const PRIORITY: RouteCategory[] = [
  "image",
  "video",
  "translate",
  "code",
  "search",
  "reasoning",
  "writing",
];

const isRich = (mime = "") =>
  mime.startsWith("image/") || mime === "application/pdf";

export function nextPick(
  route: RouteDecision,
  tried: ReadonlySet<string>,
  needsVision = false,
  smarter = false,
) {
  if (!route.level) return null;
  const level = smarter
    ? route.level === "easy"
      ? "medium"
      : "hard"
    : route.level;
  return (
    PICKS[route.preference][level].find(
      (model) =>
        !tried.has(model) &&
        !isResting(model) &&
        (!needsVision || seesImages(model)),
    ) ?? null
  );
}

export function routeModel(input: RouteInput): RouteDecision {
  const text = (input.text || "").trim();
  const preference = input.preference || "balanced";
  const scores = new Map<RouteCategory, number>();
  const signals: string[] = [];
  for (const rule of RULES) {
    if (!rule.pattern.test(text)) continue;
    scores.set(rule.category, (scores.get(rule.category) || 0) + rule.weight);
    if (!signals.includes(rule.label)) signals.push(rule.label);
  }

  const files = input.files || [];
  let category: RouteCategory | undefined;
  if (input.mode) {
    category = "search";
    signals.unshift(
      input.mode === "research" ? "Deep research is on" : "Web search is on",
    );
  }
  if (!category) {
    let best = 0;
    for (const name of PRIORITY) {
      const score = scores.get(name) || 0;
      if (score > best) {
        best = score;
        category = name;
      }
    }
  }
  // Pictures and PDFs need a model that reads them, unless the user is asking
  // for a new image or video, or explicitly requested search/research, or clearly about code.
  const hasRichFiles = files.some((file) => isRich(file.mime_type));
  if (
    hasRichFiles &&
    !input.mode &&
    category !== "image" &&
    category !== "video" &&
    !(category === "code" && (scores.get("code") || 0) >= 5)
  ) {
    category = "files";
    signals.unshift(
      `${files.length} attachment${files.length === 1 ? "" : "s"} to read`,
    );
  } else if (files.length && !category) {
    category = "files";
    signals.unshift("attached files");
  }
  if (!category) {
    const words = text.split(/\s+/).filter(Boolean).length;
    category = words <= 12 && text.length <= 90 ? "quick" : "general";
    signals.push(category === "quick" ? "short question" : "everyday question");
  }

  const cost = (model: string) => input.costOf(model) ?? 0;
  const level = levelOf({
    text,
    files: files.length,
    mode: input.mode,
    category,
  });
  const makesMedia = category === "image";
  const needsRoom =
    files.length > 0 || category === "search" || text.length > LONG_TEXT;
  const mayPay =
    input.paid === true &&
    input.mode !== "research" &&
    text.length <= LONG_TEXT &&
    files.every((file) => file.mime_type?.startsWith("image/"));
  const bought = mayPay
    ? PAID_PICKS[preference][level].filter(
        (option) =>
          input.costOf(option) !== undefined &&
          cost(option) <= (input.balance ?? 0) &&
          !isResting(option),
      )
    : [];
  const options = makesMedia
    ? PICTURES[preference]
    : [...bought, ...PICKS[preference][level]].filter(
        (option) =>
          (!hasRichFiles || seesImages(option)) &&
          (!needsRoom || providerOf(option) !== "groq"),
      );
  const ready = options.filter((option) => !isResting(option));
  const preferred = ready[0] ?? options[0];
  let model = preferred;
  let downgradedFrom: RouteAlternative | undefined;
  const balance = input.balance;
  if (balance !== undefined && cost(model) > balance) {
    const affordable = options.find((option) => cost(option) <= balance);
    if (affordable) {
      downgradedFrom = { model, label: labelOf(model), cost: cost(model) };
      model = affordable;
    }
  }
  const label = labelOf(model);
  const shortfall =
    balance !== undefined && cost(model) > balance
      ? cost(model) - balance
      : undefined;

  const alternatives = options
    .filter((option) => option !== model)
    .slice(0, 1)
    .map((option) => ({
      model: option,
      label: labelOf(option),
      cost: cost(option),
    }));
  // Always offer one free and one top model to compare against.
  for (const extra of [
    "anthropic/claude-sonnet-5.6",
    "openai/gpt-6.2-sol",
    "google/gemini-3.8-flash",
  ]) {
    if (category === "image" || category === "video") break;
    if (extra !== model && !alternatives.some((item) => item.model === extra))
      alternatives.push({
        model: extra,
        label: labelOf(extra),
        cost: cost(extra),
      });
    if (alternatives.length >= 3) break;
  }

  const reason = downgradedFrom
    ? `${label} handles ${CATEGORY_LABELS[category].toLowerCase()} well${cost(model) ? "" : " for free"}. ${downgradedFrom.label} would fit best but needs ${downgradedFrom.cost} credits.`
    : REASONS[category](label);

  return {
    model,
    label,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    reason,
    signals: signals.slice(0, 4),
    cost: cost(model),
    preference,
    level,
    search: Boolean(input.mode) || category === "search",
    downgradedFrom,
    shortfall,
    alternatives: alternatives.slice(0, 3),
  };
}
