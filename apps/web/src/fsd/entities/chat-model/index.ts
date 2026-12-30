export interface ChatModelOption {
  id: string;
  label: string;
  provider: string;
  icon: string;
  mode: "chat" | "image" | "video";
  credits?: number;
}

const ICONS: readonly (readonly [RegExp, string])[] = [
  [/^auto$/, "/images/auto-route.svg"],
  [/dall-e/, "/images/dalle-text.png"],
  [/black-forest-labs|flux/, "/images/flux-mark.svg"],
  [/leonardo/, "/images/leonardo-mark.png"],
  [/mistral|ministral|mixtral/, "/images/mistral-color.svg"],
  [/minimax/, "/images/minimax-color.svg"],
  [/stepfun/, "/images/stepfun-color.svg"],
  [/glm|zai-org/, "/images/zai-mark.svg"],
  [/granite|ibm/, "/images/ibm-mark.svg"],
  [/lfm|liquid/, "/images/liquid-mark.svg"],
  [/gemma/, "/images/gemma-color.svg"],
  [/flint|openrouter\/free/, "/images/model-open.svg"],
  [/qwen/, "/images/qwen-icon.svg"],
  [/deepseek/, "/images/models/deepseek.svg"],
  [/grok|x-ai/, "/images/models/grok.svg"],
  [/nemotron|nvidia\//, "/images/nvidia-icon.svg"],
  [/llama|muse-|\/meta\//, "/images/meta-icon.svg"],
  [/gemini|google/, "/images/google-gemini.svg"],
  [/openai|gpt/, "/images/openai-mark.svg"],
  [/anthropic|claude/, "/images/claude-ai.svg"],
  [/kling/, "/images/kling-video.svg"],
];

export const OPEN_MODEL_ICON = "/images/model-open.svg";

export function chatModelIcon(id: string): string {
  const value = id.toLowerCase();
  return ICONS.find(([pattern]) => pattern.test(value))?.[1] ?? OPEN_MODEL_ICON;
}

export const MIXED_FAMILY = "More models";

export const FAMILY_ORDER = [
  "Claude", "OpenAI", "Gemini", "Grok", "DeepSeek", "GLM", "Meta", "Qwen", "Kimi",
  "Mistral", "Gemma", "NVIDIA Nemotron", "MiniMax", "StepFun", MIXED_FAMILY, "FLUX", "Leonardo",
];

const FAMILIES: readonly (readonly [RegExp, string])[] = [
  [/gemma/, "Gemma"],
  [/gemini/, "Gemini"],
  [/claude/, "Claude"],
  [/flux/, "FLUX"],
  [/leonardo/, "Leonardo"],
  [/qwen/, "Qwen"],
  [/kimi|moonshot/, "Kimi"],
  [/deepseek/, "DeepSeek"],
  [/grok|x-ai/, "Grok"],
  [/llama|muse-/, "Meta"],
  [/mistral/, "Mistral"],
  [/minimax/, "MiniMax"],
  [/stepfun/, "StepFun"],
  [/glm/, "GLM"],
  [/nemotron/, "NVIDIA Nemotron"],
  [/openai|gpt/, "OpenAI"],
];

export function chatModelFamily(id: string): string {
  const value = id.toLowerCase();
  return FAMILIES.find(([pattern]) => pattern.test(value))?.[1] ?? MIXED_FAMILY;
}

export interface ChatModelGroup {
  name: string;
  icon: string;
  models: ChatModelOption[];
}

export function groupChatModels(models: readonly ChatModelOption[], favorites: readonly string[] = []): ChatModelGroup[] {
  const groups = new Map<string, ChatModelOption[]>();
  for (const model of models) groups.set(model.provider, [...(groups.get(model.provider) ?? []), model]);
  const rank = (name: string) => FAMILY_ORDER.indexOf(name);
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([name, items]) => ({
      name,
      icon: name === MIXED_FAMILY ? OPEN_MODEL_ICON : items[0].icon,
      models: [...items].sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id))),
    }));
}

const chat = (id: string, label: string, credits?: number): ChatModelOption => ({
  id,
  label,
  provider: chatModelFamily(id),
  icon: chatModelIcon(id),
  mode: "chat",
  ...(credits ? { credits } : {}),
});
const image = (id: string, label: string): ChatModelOption => ({ ...chat(id, label), mode: "image" });

export const AUTO_CREDITS = { economy: 5, balanced: 30, quality: 75 } as const;

export const CHAT_MODELS: readonly ChatModelOption[] = [
  { ...chat("auto", "Auto"), provider: "Auto" },
  chat("anthropic/claude-opus-5.6", "Claude Opus 5.6", 75),
  chat("anthropic/claude-fable-5.2", "Claude Fable 5.2", 150),
  chat("anthropic/claude-sonnet-5.6", "Claude Sonnet 5.6", 40),
  chat("anthropic/claude-haiku-5.5", "Claude Haiku 5.5", 5),
  chat("openai/gpt-6.3-astra", "GPT-6.3 Astra", 150),
  chat("openai/gpt-6.2-sol", "GPT-6.2 Sol", 40),
  chat("openai/gpt-6.1-terra", "GPT-6.1 Terra", 20),
  chat("openai/gpt-6-luna", "GPT-6 Luna", 5),
  chat("groq/openai/gpt-oss-120b", "GPT-OSS 120B"),
  chat("groq/openai/gpt-oss-20b", "GPT-OSS 20B"),
  chat("google/gemini-4-neon", "Gemini 4 Neon", 60),
  chat("google/gemini-helium", "Gemini 4 Helium", 30),
  chat("google/gemini-4-carbon", "Gemini 4 Carbon", 75),
  chat("google/gemini-4-hydrogen", "Gemini 4 Hydrogen", 30),
  chat("google/gemini-4-argon", "Gemini 4 Argon", 75),
  chat("google/gemini-3.8-flash", "Gemini 3.8 Flash"),
  chat("google/gemini-3.6-flash", "Gemini 3.6 Flash"),
  chat("google/gemini-3-flash-preview", "Gemini 3 Flash"),
  chat("google/gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"),
  chat("google/gemini-3.1-flash-lite", "Gemini 3.1 Flash-Lite"),
  chat("x-ai/grok-4.7", "Grok 4.7", 30),
  chat("deepseek/deepseek-v4.1-flash-1214", "DeepSeek V4.1 Flash", 5),
  chat("deepseek/deepseek-v4-pro-0813", "DeepSeek V4 Pro", 20),
  chat("z-ai/glm-5.4", "GLM 5.4", 20),
  chat("z-ai/glm-5.3:free", "GLM 5.3"),
  chat("nim/z-ai/glm-5.3-flash", "GLM 5.3 Flash"),
  chat("cf/zai-org/glm-4.7-flash", "GLM 4.7 Flash"),
  chat("meta/muse-wonder", "Muse Wonder", 75),
  chat("meta/muse-ember-1.1", "Muse Ember 1.1", 5),
  chat("meta/muse-spark-1.3", "Muse Spark 1.3", 20),
  chat("meta/muse-glimmer-1.5", "Muse Glimmer 1.5", 5),
  chat("cf/meta/llama-4-scout-17b-16e-instruct", "Llama 4 Scout"),
  chat("cf/meta/llama-3.3-70b-instruct-fp8-fast", "Llama 3.3 70B"),
  chat("qwen/qwen4-max", "Qwen 4 Max", 20),
  chat("nim/qwen/qwen4-35b-a3b", "Qwen 4 35B"),
  chat("groq/qwen/qwen3.8-27b", "Qwen 3.8"),
  chat("cf/qwen/qwen2.5-coder-32b-instruct", "Qwen 2.5 Coder"),
  chat("moonshotai/kimi-k3.2-flash", "Kimi K3.2 Flash", 5),
  chat("nim/moonshotai/kimi-k3.1-pro", "Kimi K3.1 Pro"),
  chat("mistralai/mistral-5-flash", "Mistral 5 Flash", 5),
  chat("mistralai/mistral-large-4-0", "Mistral Large 4", 10),
  chat("cf/mistralai/mistral-small-3.1-24b-instruct", "Mistral Small 3.1"),
  chat("google/gemma-4-31b-it", "Gemma 4 31B"),
  chat("google/gemma-4-26b-a4b-it", "Gemma 4 26B"),
  chat("nvidia/nemotron-3-ultra-550b-a55b:free", "Nemotron 3 Ultra"),
  chat("nvidia/nemotron-3.5-super-vl:free", "Nemotron 3.5 Super"),
  chat("nvidia/nemotron-3.5-lightning:free", "Nemotron 3.5 Lightning"),
  chat("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "Nemotron 3 Nano Omni"),
  chat("nim/nvidia/nemotron-3.5-bolt-e4b", "Nemotron 3.5 Bolt"),
  chat("minimax/minimax-m4", "MiniMax M4", 15),
  chat("nim/minimaxai/minimax-m3.1-flash", "MiniMax M3.1 Flash"),
  chat("stepfun/step-5", "Step 5", 15),
  chat("nim/stepfun-ai/step-5-preview", "Step 5 Preview"),
  chat("amazon/ergo-1.0", "Amazon Ergo", 15),
  chat("tencent/hy4", "Tencent Hy4", 10),
  chat("xiaomi/mimo-v2.6-pro", "MiMo V2.6 Pro", 5),
  chat("prime-intellect/intellect-4:free", "INTELLECT-4"),
  chat("particle-ai/particle-1:free", "Particle-1"),
  chat("recursive/flint-v1.1:free", "Flint 1.1"),
  chat("liquid/lfm-3-1.7b:free", "LFM 3"),
  chat("cf/ibm-granite/granite-4.0-h-micro", "Granite 4.0 Micro"),
  image("cf/black-forest-labs/flux-2-dev", "FLUX.2 Dev"),
  image("cf/leonardo/lucid-origin", "Lucid Origin"),
  image("cf/black-forest-labs/flux-2-klein-9b", "FLUX.2 Klein 9B"),
  image("cf/leonardo/phoenix-1.0", "Phoenix 1.0"),
  image("cf/black-forest-labs/flux-2-klein-4b", "FLUX.2 Klein 4B"),
  image("nim/black-forest-labs/flux.1-schnell", "FLUX.1 Schnell"),
];
