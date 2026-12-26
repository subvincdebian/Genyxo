import { Injectable } from "@nestjs/common";

export enum ModelType {
  TEXT = "text",
  IMAGE = "image",
  VIDEO = "video",
}

@Injectable()
export class PricingService {
  private readonly MODELS_CONFIG = {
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
    "nim/mistralai/mistral-large-4-1t-a52b": { cost: 0, type: ModelType.TEXT },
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
    "recursive/flint-v1.0:free": { cost: 0, type: ModelType.TEXT },
    "liquid/lfm-3-1.7b:free": { cost: 0, type: ModelType.TEXT },
    "openrouter/free": { cost: 0, type: ModelType.TEXT },
    // Default chat model: the newest Flash-Lite on the Gemini API key, free for signed-in users.
    "google/gemini-3.5-flash-lite": { cost: 0, type: ModelType.TEXT },
    "google/gemini-3.5-flash": { cost: 0, type: ModelType.TEXT },
    "google/gemini-3.5-live-translate-preview": {
      cost: 0,
      type: ModelType.TEXT,
    },
    "google/gemini-3.1-flash-lite": { cost: 0, type: ModelType.TEXT },
    "google/gemini-2.5-pro": { cost: 0, type: ModelType.TEXT },
    "google/gemini-2.5-flash": { cost: 0, type: ModelType.TEXT },
    "google/gemini-2.5-flash-native-audio-preview-12-2025": {
      cost: 0,
      type: ModelType.TEXT,
    },
    "google/gemini-embedding-2": { cost: 0, type: ModelType.TEXT },
    "google/gemini-robotics-er-1.6-preview": { cost: 0, type: ModelType.TEXT },
    "google/gemma-4-31b-it:free": { cost: 0, type: ModelType.TEXT },
    // Paid models on OpenRouter, checked against openrouter.ai/api/v1/models.
    // A message is priced so that even a long one (30k tokens of context and
    // a 12k-token answer at the provider's price) never costs more than it
    // earns at the cheapest credit pack ($0.0049 a credit); typical messages
    // leave a wide margin. Failed answers are refunded.
    "anthropic/claude-fable-5.2": { cost: 150, type: ModelType.TEXT },
    "anthropic/claude-fable-5.1": { cost: 185, type: ModelType.TEXT },
    "anthropic/claude-fable-5": { cost: 185, type: ModelType.TEXT },
    "anthropic/claude-opus-5.5": { cost: 75, type: ModelType.TEXT },
    "anthropic/claude-opus-5": { cost: 95, type: ModelType.TEXT },
    "anthropic/claude-sonnet-5.5": { cost: 40, type: ModelType.TEXT },
    "anthropic/claude-sonnet-5": { cost: 40, type: ModelType.TEXT },
    "anthropic/claude-haiku-5.5": { cost: 5, type: ModelType.TEXT },
    "openai/gpt-6.2-astra": { cost: 150, type: ModelType.TEXT },
    "openai/gpt-6-astra": { cost: 185, type: ModelType.TEXT },
    "openai/gpt-6.2-sol": { cost: 40, type: ModelType.TEXT },
    "openai/gpt-6.1-sol": { cost: 40, type: ModelType.TEXT },
    "openai/gpt-6-sol": { cost: 40, type: ModelType.TEXT },
    "openai/gpt-6.1-terra": { cost: 20, type: ModelType.TEXT },
    "openai/gpt-6-luna": { cost: 5, type: ModelType.TEXT },
    "google/gemini-4-argon": { cost: 40, type: ModelType.TEXT },
    "google/gemini-4-carbon": { cost: 40, type: ModelType.TEXT },
    "google/gemini-4-neon": { cost: 60, type: ModelType.TEXT },
    "google/gemini-4-hydrogen": { cost: 30, type: ModelType.TEXT },
    "openai/gpt-5.1": { cost: 150, type: ModelType.TEXT },
    "openai/gpt-5-mini": { cost: 70, type: ModelType.TEXT },
    "openai/gpt-5-nano": { cost: 45, type: ModelType.TEXT },
    "openai/gpt-4.1": { cost: 55, type: ModelType.TEXT },
    "openai/gpt-4.1-mini": { cost: 25, type: ModelType.TEXT },
    "openai/gpt-4o": { cost: 40, type: ModelType.TEXT },
    "openai/gpt-4o-mini": { cost: 20, type: ModelType.TEXT },
    "openai/o1-preview": { cost: 100, type: ModelType.TEXT },
    "openai/o3-reasoning": { cost: 150, type: ModelType.TEXT },
    "anthropic/claude-sonnet-4.6": { cost: 75, type: ModelType.TEXT },
    "anthropic/claude-sonnet-4.5": { cost: 70, type: ModelType.TEXT },
    "anthropic/claude-opus-4.6": { cost: 150, type: ModelType.TEXT },
    "anthropic/claude-opus-4.5": { cost: 140, type: ModelType.TEXT },
    "anthropic/claude-haiku-4.5": { cost: 50, type: ModelType.TEXT },
    "anthropic/claude-3-haiku": { cost: 30, type: ModelType.TEXT },
    // 'deepseek/deepseek-chat': { cost: 5 },
    // 'google/gemini-pro-1.5': { cost: 30 },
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

  getModelConfig(modelId: string) {
    if (!Object.hasOwn(this.MODELS_CONFIG, modelId)) return undefined;
    return this.MODELS_CONFIG[modelId as keyof typeof this.MODELS_CONFIG];
  }

  getCost(modelId: string): number {
    return this.getModelConfig(modelId)?.cost ?? 0;
  }
}
