import { Injectable } from "@nestjs/common";

export enum ModelType {
  TEXT = "text",
  IMAGE = "image",
  VIDEO = "video",
}

export interface ModelConfig {
  cost: number;
  type: ModelType;
  usd?: { input: number; output: number };
}

const RETIRED: Record<string, string> = {
  "google/gemini-3.5-flash": "google/gemini-3.8-flash",
  "google/gemini-2.5-pro": "google/gemini-3.8-flash",
  "google/gemini-2.5-flash": "google/gemini-3.5-flash-lite",
  "google/gemini-4-helium": "google/gemini-helium",
  "google/gemma-4-31b-it:free": "google/gemma-4-31b-it",
  "recursive/flint-v1.0:free": "recursive/flint-v1.1:free",
  "anthropic/claude-fable-5.1": "anthropic/claude-fable-5.2",
  "anthropic/claude-fable-5": "anthropic/claude-fable-5.2",
  "anthropic/claude-opus-5": "anthropic/claude-opus-5.6",
  "anthropic/claude-opus-4.6": "anthropic/claude-opus-5.6",
  "anthropic/claude-opus-4.5": "anthropic/claude-opus-5.6",
  "anthropic/claude-sonnet-5": "anthropic/claude-sonnet-5.6",
  "anthropic/claude-sonnet-4.6": "anthropic/claude-sonnet-5.6",
  "anthropic/claude-sonnet-4.5": "anthropic/claude-sonnet-5.6",
  "anthropic/claude-haiku-4.5": "anthropic/claude-haiku-5.5",
  "anthropic/claude-3-haiku": "anthropic/claude-haiku-5.5",
  "nim/mistralai/mistral-large-4-1t-a52b":
    "cf/mistralai/mistral-small-3.1-24b-instruct",
  "anthropic/claude-opus-5.5": "anthropic/claude-opus-5.6",
  "anthropic/claude-sonnet-5.5": "anthropic/claude-sonnet-5.6",
  "openai/gpt-6.2-astra": "openai/gpt-6.3-astra",
  "openai/gpt-6-astra": "openai/gpt-6.3-astra",
  "openai/gpt-6.1-sol": "openai/gpt-6.2-sol",
  "openai/gpt-6-sol": "openai/gpt-6.2-sol",
  "openai/gpt-5.1": "openai/gpt-6.2-sol",
  "openai/o1-preview": "openai/gpt-6.2-sol",
  "openai/o3-reasoning": "openai/gpt-6.2-sol",
  "openai/gpt-4.1": "openai/gpt-6.1-terra",
  "openai/gpt-4o": "openai/gpt-6.1-terra",
  "openai/gpt-5-mini": "openai/gpt-6-luna",
  "openai/gpt-5-nano": "openai/gpt-6-luna",
  "openai/gpt-4.1-mini": "openai/gpt-6-luna",
  "openai/gpt-4o-mini": "openai/gpt-6-luna",
};

export const currentModel = (id: string) =>
  Object.hasOwn(RETIRED, id) ? RETIRED[id] : id;

export const RESERVE_ONLY: ReadonlySet<string> = new Set([
  "openrouter/free",
  "cf/openai/gpt-oss-120b",
  "nim/nvidia/nemotron-3-ultra-550b-a55b",
  "nim/nvidia/nemotron-3.5-super-vl-120b-a12b",
  "nim/nvidia/nemotron-3.5-lightning-30b-a3b",
]);

@Injectable()
export class PricingService {
  private readonly MODELS_CONFIG: Record<string, ModelConfig> = {
    // OpenRouter free models, checked against openrouter.ai/api/v1/models.
    "nvidia/nemotron-3-ultra-550b-a55b:free": { cost: 0, type: ModelType.TEXT },
    "nvidia/nemotron-3.5-super-vl:free": { cost: 0, type: ModelType.TEXT },
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": {
      cost: 0,
      type: ModelType.TEXT,
    },
    // Groq free tier (console.groq.com): fast open models, checked against /openai/v1/models.
    "groq/openai/gpt-oss-120b": { cost: 0, type: ModelType.TEXT },
    "groq/openai/gpt-oss-20b": { cost: 0, type: ModelType.TEXT },
    "groq/qwen/qwen3.8-27b": { cost: 0, type: ModelType.TEXT },
    // Cloudflare Workers AI: free daily allowance on the account, checked by real calls.
    "cf/meta/llama-3.3-70b-instruct-fp8-fast": {
      cost: 0,
      type: ModelType.TEXT,
    },
    "cf/meta/llama-4-scout-17b-16e-instruct": { cost: 0, type: ModelType.TEXT },
    "cf/mistralai/mistral-small-3.1-24b-instruct": {
      cost: 0,
      type: ModelType.TEXT,
    },
    "cf/qwen/qwen2.5-coder-32b-instruct": { cost: 0, type: ModelType.TEXT },
    "cf/openai/gpt-oss-120b": { cost: 0, type: ModelType.TEXT },
    "cf/zai-org/glm-4.7-flash": { cost: 0, type: ModelType.TEXT },
    "cf/ibm-granite/granite-4.0-h-micro": { cost: 0, type: ModelType.TEXT },
    "nim/black-forest-labs/flux.1-schnell": { cost: 0, type: ModelType.IMAGE },
    "cf/black-forest-labs/flux-2-dev": { cost: 0, type: ModelType.IMAGE },
    "cf/leonardo/lucid-origin": { cost: 0, type: ModelType.IMAGE },
    "cf/black-forest-labs/flux-2-klein-9b": { cost: 0, type: ModelType.IMAGE },
    "cf/leonardo/phoenix-1.0": { cost: 0, type: ModelType.IMAGE },
    "cf/black-forest-labs/flux-2-klein-4b": { cost: 0, type: ModelType.IMAGE },
    "cf/black-forest-labs/flux-1-schnell": { cost: 0, type: ModelType.IMAGE },
    // NVIDIA NIM free tier (build.nvidia.com): checked for tools and vision.
    "nim/moonshotai/kimi-k3.1-pro": { cost: 0, type: ModelType.TEXT },
    "nim/qwen/qwen4-35b-a3b": { cost: 0, type: ModelType.TEXT },
    "nim/z-ai/glm-5.3-flash": { cost: 0, type: ModelType.TEXT },
    "nim/minimaxai/minimax-m3.1-flash": { cost: 0, type: ModelType.TEXT },
    "nim/stepfun-ai/step-5-preview": { cost: 0, type: ModelType.TEXT },
    "nim/nvidia/nemotron-3.5-bolt-e4b": { cost: 0, type: ModelType.TEXT },
    "nim/nvidia/nemotron-3-ultra-550b-a55b": { cost: 0, type: ModelType.TEXT },
    "nim/nvidia/nemotron-3.5-super-vl-120b-a12b": {
      cost: 0,
      type: ModelType.TEXT,
    },
    "nim/nvidia/nemotron-3.5-lightning-30b-a3b": {
      cost: 0,
      type: ModelType.TEXT,
    },
    // More OpenRouter free models; "openrouter/free" picks any free model that is up.
    "nvidia/nemotron-3.5-lightning:free": { cost: 0, type: ModelType.TEXT },
    "recursive/flint-v1.1:free": { cost: 0, type: ModelType.TEXT },
    "z-ai/glm-5.3:free": { cost: 0, type: ModelType.TEXT },
    "prime-intellect/intellect-4:free": { cost: 0, type: ModelType.TEXT },
    "particle-ai/particle-1:free": { cost: 0, type: ModelType.TEXT },
    "liquid/lfm-3-1.7b:free": { cost: 0, type: ModelType.TEXT },
    "openrouter/free": { cost: 0, type: ModelType.TEXT },
    // Default chat model: the newest Flash-Lite on the Gemini API key, free for signed-in users.
    "google/gemini-3.5-flash-lite": { cost: 0, type: ModelType.TEXT },
    "google/gemini-3.8-flash": { cost: 0, type: ModelType.TEXT },
    "google/gemini-3.6-flash": { cost: 0, type: ModelType.TEXT },
    "google/gemini-3-flash-preview": { cost: 0, type: ModelType.TEXT },
    "google/gemini-3.5-live-translate-preview": {
      cost: 0,
      type: ModelType.TEXT,
    },
    "google/gemini-3.1-flash-lite": { cost: 0, type: ModelType.TEXT },
    "google/gemini-2.5-flash-native-audio-preview-12-2025": {
      cost: 0,
      type: ModelType.TEXT,
    },
    "google/gemini-embedding-2": { cost: 0, type: ModelType.TEXT },
    "google/gemini-robotics-er-1.6-preview": { cost: 0, type: ModelType.TEXT },
    "google/gemma-4-31b-it": { cost: 0, type: ModelType.TEXT },
    "google/gemma-4-26b-a4b-it": { cost: 0, type: ModelType.TEXT },
    // Paid models on OpenRouter, checked against openrouter.ai/api/v1/models.
    // A message is priced so that a long one (20k tokens of context and an
    // 8k-token answer) fits into 86% of what its credits bring after payment
    // fees and referral rewards. routing/spend-guard.ts holds every request to
    // that limit, so a longer one is cut or moves to a free model.
    "anthropic/claude-opus-5.6": {
      cost: 75,
      type: ModelType.TEXT,
      usd: { input: 4, output: 20 },
    },
    "anthropic/claude-sonnet-5.6": {
      cost: 40,
      type: ModelType.TEXT,
      usd: { input: 2, output: 10 },
    },
    "anthropic/claude-haiku-5.5": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.1, output: 0.5 },
    },
    "openai/gpt-6.3-astra": {
      cost: 150,
      type: ModelType.TEXT,
      usd: { input: 8, output: 40 },
    },
    "openai/gpt-6.2-sol": {
      cost: 40,
      type: ModelType.TEXT,
      usd: { input: 2, output: 10 },
    },
    "openai/gpt-6.1-terra": {
      cost: 20,
      type: ModelType.TEXT,
      usd: { input: 1, output: 5 },
    },
    "openai/gpt-6-luna": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.1, output: 0.5 },
    },
    "google/gemini-4-neon": {
      cost: 60,
      type: ModelType.TEXT,
      usd: { input: 3, output: 15 },
    },
    "google/gemini-helium": {
      cost: 30,
      type: ModelType.TEXT,
      usd: { input: 1.5, output: 7.5 },
    },
    "x-ai/grok-4.7": {
      cost: 30,
      type: ModelType.TEXT,
      usd: { input: 2, output: 6 },
    },
    "deepseek/deepseek-v4.1-flash-1214": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.3, output: 1.2 },
    },
    "z-ai/glm-5.4": {
      cost: 20,
      type: ModelType.TEXT,
      usd: { input: 1.4, output: 4.4 },
    },
    "qwen/qwen4-max": {
      cost: 20,
      type: ModelType.TEXT,
      usd: { input: 1.425, output: 4.275 },
    },
    "moonshotai/kimi-k3.2-flash": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.3, output: 1.2 },
    },
    "mistralai/mistral-5-flash": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.084, output: 0.24 },
    },
    "meta/muse-wonder": {
      cost: 75,
      type: ModelType.TEXT,
      usd: { input: 4, output: 20 },
    },
    "meta/muse-ember-1.1": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.07, output: 0.35 },
    },
    "minimax/minimax-m4": {
      cost: 15,
      type: ModelType.TEXT,
      usd: { input: 0.8, output: 3.1 },
    },
    "stepfun/step-5": {
      cost: 15,
      type: ModelType.TEXT,
      usd: { input: 1, output: 2.7 },
    },
    "amazon/ergo-1.0": {
      cost: 15,
      type: ModelType.TEXT,
      usd: { input: 1, output: 3 },
    },
    "tencent/hy4": {
      cost: 10,
      type: ModelType.TEXT,
      usd: { input: 0.417, output: 1.251 },
    },
    "xiaomi/mimo-v2.6-pro": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.435, output: 0.87 },
    },
    "anthropic/claude-fable-5.2": {
      cost: 150,
      type: ModelType.TEXT,
      usd: { input: 8, output: 40 },
    },
    "google/gemini-4-carbon": {
      cost: 75,
      type: ModelType.TEXT,
      usd: { input: 4, output: 20 },
    },
    "google/gemini-4-argon": {
      cost: 75,
      type: ModelType.TEXT,
      usd: { input: 4, output: 20 },
    },
    "google/gemini-4-hydrogen": {
      cost: 30,
      type: ModelType.TEXT,
      usd: { input: 1.5, output: 7.5 },
    },
    "deepseek/deepseek-v4-pro-0813": {
      cost: 20,
      type: ModelType.TEXT,
      usd: { input: 1.32, output: 3.96 },
    },
    "mistralai/mistral-large-4-0": {
      cost: 10,
      type: ModelType.TEXT,
      usd: { input: 0.7, output: 2.1 },
    },
    "meta/muse-spark-1.3": {
      cost: 20,
      type: ModelType.TEXT,
      usd: { input: 1.25, output: 4.25 },
    },
    "meta/muse-glimmer-1.5": {
      cost: 5,
      type: ModelType.TEXT,
      usd: { input: 0.3, output: 1.2 },
    },
    "openai/dall-e-3": { cost: 120, type: ModelType.IMAGE },
    "kling-video": { cost: 500, type: ModelType.VIDEO },
  };

  /** Read the current server configuration without exposing or mutating its backing table. */
  listModels() {
    return Object.entries(this.MODELS_CONFIG).map(([id, { cost, type }]) => ({
      id,
      cost,
      type,
    }));
  }

  getModelConfig(modelId: string): ModelConfig | undefined {
    const id = currentModel(modelId);
    return Object.hasOwn(this.MODELS_CONFIG, id)
      ? this.MODELS_CONFIG[id]
      : undefined;
  }

  getCost(modelId: string): number {
    return this.getModelConfig(modelId)?.cost ?? 0;
  }
}
