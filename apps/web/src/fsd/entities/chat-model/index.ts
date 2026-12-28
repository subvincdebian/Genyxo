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
  [/llama|\/meta\//, "/images/meta-icon.svg"],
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

const FAMILY_ORDER = ["Gemini", "Claude", "OpenAI", "Qwen", "Llama", "Mistral", "MiniMax", "StepFun", "GLM", "NVIDIA Nemotron", "Gemma", MIXED_FAMILY, "FLUX", "Leonardo"];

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

export const CHAT_MODELS: readonly ChatModelOption[] = [
  { id: "auto", label: "Auto", provider: "Auto", icon: chatModelIcon("auto"), mode: "chat" },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", provider: "Claude", icon: chatModelIcon("anthropic/claude-opus-5.5"), mode: "chat", credits: 75 },
  { id: "anthropic/claude-fable-5.2", label: "Claude Fable 5.2", provider: "Claude", icon: chatModelIcon("anthropic/claude-fable-5.2"), mode: "chat", credits: 150 },
  { id: "anthropic/claude-fable-5.1", label: "Claude Fable 5.1", provider: "Claude", icon: chatModelIcon("anthropic/claude-fable-5.1"), mode: "chat", credits: 185 },
  { id: "anthropic/claude-fable-5", label: "Claude Fable 5", provider: "Claude", icon: chatModelIcon("anthropic/claude-fable-5"), mode: "chat", credits: 185 },
  { id: "anthropic/claude-opus-5", label: "Claude Opus 5", provider: "Claude", icon: chatModelIcon("anthropic/claude-opus-5"), mode: "chat", credits: 95 },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", provider: "Claude", icon: chatModelIcon("anthropic/claude-sonnet-5.5"), mode: "chat", credits: 40 },
  { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5", provider: "Claude", icon: chatModelIcon("anthropic/claude-sonnet-5"), mode: "chat", credits: 40 },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", provider: "Claude", icon: chatModelIcon("anthropic/claude-haiku-5.5"), mode: "chat", credits: 5 },
  { id: "openai/gpt-6.2-astra", label: "GPT-6.2 Astra", provider: "OpenAI", icon: chatModelIcon("openai/gpt-6.2-astra"), mode: "chat", credits: 150 },
  { id: "openai/gpt-6-astra", label: "GPT-6 Astra", provider: "OpenAI", icon: chatModelIcon("openai/gpt-6-astra"), mode: "chat", credits: 185 },
  { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol", provider: "OpenAI", icon: chatModelIcon("openai/gpt-6.2-sol"), mode: "chat", credits: 40 },
  { id: "openai/gpt-6.1-sol", label: "GPT-6.1 Sol", provider: "OpenAI", icon: chatModelIcon("openai/gpt-6.1-sol"), mode: "chat", credits: 40 },
  { id: "openai/gpt-6-sol", label: "GPT-6 Sol", provider: "OpenAI", icon: chatModelIcon("openai/gpt-6-sol"), mode: "chat", credits: 40 },
  { id: "openai/gpt-6.1-terra", label: "GPT-6.1 Terra", provider: "OpenAI", icon: chatModelIcon("openai/gpt-6.1-terra"), mode: "chat", credits: 20 },
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna", provider: "OpenAI", icon: chatModelIcon("openai/gpt-6-luna"), mode: "chat", credits: 5 },
  { id: "google/gemini-4-argon", label: "Gemini 4 Argon", provider: "Gemini", icon: chatModelIcon("google/gemini-4-argon"), mode: "chat", credits: 40 },
  { id: "google/gemini-4-carbon", label: "Gemini 4 Carbon", provider: "Gemini", icon: chatModelIcon("google/gemini-4-carbon"), mode: "chat", credits: 40 },
  { id: "google/gemini-4-neon", label: "Gemini 4 Neon", provider: "Gemini", icon: chatModelIcon("google/gemini-4-neon"), mode: "chat", credits: 60 },
  { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen", provider: "Gemini", icon: chatModelIcon("google/gemini-4-hydrogen"), mode: "chat", credits: 30 },
  { id: "google/gemini-3.5-flash", label: "Gemini 3.5 Flash", provider: "Gemini", icon: chatModelIcon("google/gemini-3.5-flash"), mode: "chat" },
  { id: "google/gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", provider: "Gemini", icon: chatModelIcon("google/gemini-3.5-flash-lite"), mode: "chat" },
  { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "Gemini", icon: chatModelIcon("google/gemini-2.5-flash"), mode: "chat" },
  { id: "google/gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", provider: "Gemini", icon: chatModelIcon("google/gemini-3.1-flash-lite"), mode: "chat" },
  { id: "groq/openai/gpt-oss-120b", label: "GPT-OSS 120B", provider: "OpenAI", icon: chatModelIcon("groq/openai/gpt-oss-120b"), mode: "chat" },
  { id: "groq/openai/gpt-oss-20b", label: "GPT-OSS 20B", provider: "OpenAI", icon: chatModelIcon("groq/openai/gpt-oss-20b"), mode: "chat" },
  { id: "groq/qwen/qwen3.8-27b", label: "Qwen 3.8", provider: "Qwen", icon: chatModelIcon("groq/qwen/qwen3.8-27b"), mode: "chat" },
  { id: "cf/qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder", provider: "Qwen", icon: chatModelIcon("cf/qwen/qwen2.5-coder-32b-instruct"), mode: "chat" },
  { id: "cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B", provider: "Llama", icon: chatModelIcon("cf/meta/llama-3.3-70b-instruct-fp8-fast"), mode: "chat" },
  { id: "cf/meta/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout", provider: "Llama", icon: chatModelIcon("cf/meta/llama-4-scout-17b-16e-instruct"), mode: "chat" },
  { id: "nim/mistralai/mistral-large-4-1t-a52b", label: "Mistral Large 4", provider: "Mistral", icon: chatModelIcon("nim/mistralai/mistral-large-4-1t-a52b"), mode: "chat" },
  { id: "cf/mistralai/mistral-small-3.1-24b-instruct", label: "Mistral Small 3.1", provider: "Mistral", icon: chatModelIcon("cf/mistralai/mistral-small-3.1-24b-instruct"), mode: "chat" },
  { id: "nim/minimaxai/minimax-m3.1-flash", label: "MiniMax M3.1 Flash", provider: "MiniMax", icon: chatModelIcon("nim/minimaxai/minimax-m3.1-flash"), mode: "chat" },
  { id: "nim/stepfun-ai/step-5-preview", label: "Step 5", provider: "StepFun", icon: chatModelIcon("nim/stepfun-ai/step-5-preview"), mode: "chat" },
  { id: "cf/zai-org/glm-4.7-flash", label: "GLM 4.7 Flash", provider: "GLM", icon: chatModelIcon("cf/zai-org/glm-4.7-flash"), mode: "chat" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra", provider: "NVIDIA Nemotron", icon: chatModelIcon("nvidia/nemotron-3-ultra-550b-a55b:free"), mode: "chat" },
  { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super", provider: "NVIDIA Nemotron", icon: chatModelIcon("nvidia/nemotron-3.5-super-vl:free"), mode: "chat" },
  { id: "nvidia/nemotron-3.5-lightning:free", label: "Nemotron 3.5 Lightning", provider: "NVIDIA Nemotron", icon: chatModelIcon("nvidia/nemotron-3.5-lightning:free"), mode: "chat" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", label: "Nemotron 3 Nano Omni", provider: "NVIDIA Nemotron", icon: chatModelIcon("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"), mode: "chat" },
  { id: "nim/nvidia/nemotron-3.5-bolt-e4b", label: "Nemotron 3.5 Bolt", provider: "NVIDIA Nemotron", icon: chatModelIcon("nim/nvidia/nemotron-3.5-bolt-e4b"), mode: "chat" },
  { id: "google/gemma-4-31b-it:free", label: "Gemma 4", provider: "Gemma", icon: chatModelIcon("google/gemma-4-31b-it:free"), mode: "chat" },
  { id: "cf/ibm-granite/granite-4.0-h-micro", label: "Granite 4.0 Micro", provider: "More models", icon: chatModelIcon("cf/ibm-granite/granite-4.0-h-micro"), mode: "chat" },
  { id: "recursive/flint-v1.0:free", label: "Flint 1.0", provider: "More models", icon: chatModelIcon("recursive/flint-v1.0:free"), mode: "chat" },
  { id: "liquid/lfm-3-1.7b:free", label: "LFM 3", provider: "More models", icon: chatModelIcon("liquid/lfm-3-1.7b:free"), mode: "chat" },
  { id: "cf/black-forest-labs/flux-2-dev", label: "FLUX.2 Dev", provider: "FLUX", icon: chatModelIcon("cf/black-forest-labs/flux-2-dev"), mode: "image" },
  { id: "cf/leonardo/lucid-origin", label: "Lucid Origin", provider: "Leonardo", icon: chatModelIcon("cf/leonardo/lucid-origin"), mode: "image" },
  { id: "cf/black-forest-labs/flux-2-klein-9b", label: "FLUX.2 Klein 9B", provider: "FLUX", icon: chatModelIcon("cf/black-forest-labs/flux-2-klein-9b"), mode: "image" },
  { id: "cf/leonardo/phoenix-1.0", label: "Phoenix 1.0", provider: "Leonardo", icon: chatModelIcon("cf/leonardo/phoenix-1.0"), mode: "image" },
  { id: "cf/black-forest-labs/flux-2-klein-4b", label: "FLUX.2 Klein 4B", provider: "FLUX", icon: chatModelIcon("cf/black-forest-labs/flux-2-klein-4b"), mode: "image" },
  { id: "nim/black-forest-labs/flux.1-schnell", label: "FLUX.1 Schnell", provider: "FLUX", icon: chatModelIcon("nim/black-forest-labs/flux.1-schnell"), mode: "image" },
];
