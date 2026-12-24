export interface ChatModelOption {
  id: string;
  label: string;
  provider: string;
  icon: string;
  mode: "chat" | "image" | "video";
  credits?: number;
}

export const CHAT_MODELS: readonly ChatModelOption[] = [
  { id: "auto", label: "Auto", provider: "Recommended", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-3.5-flash", label: "Gemini 3.5 Flash", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat" },
  { id: "google/gemini-4-neon", label: "Gemini 4 Neon", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 60 },
  { id: "google/gemini-4-argon", label: "Gemini 4 Argon", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 40 },
  { id: "google/gemini-4-carbon", label: "Gemini 4 Carbon", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 40 },
  { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen", provider: "Google", icon: "/images/models/gemini.svg", mode: "chat", credits: 30 },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", provider: "Anthropic", icon: "/images/models/claude-ai.svg", mode: "chat", credits: 75 },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", provider: "Anthropic", icon: "/images/models/claude-ai.svg", mode: "chat", credits: 40 },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", provider: "Anthropic", icon: "/images/models/claude-ai.svg", mode: "chat", credits: 5 },
  { id: "openai/gpt-6.2-astra", label: "GPT-6.2 Astra", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 150 },
  { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 40 },
  { id: "openai/gpt-6.1-terra", label: "GPT-6.1 Terra", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 20 },
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna", provider: "OpenAI", icon: "/images/models/openai.svg", mode: "chat", credits: 5 },
  { id: "cf/meta/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout", provider: "Meta", icon: "/images/models/meta.svg", mode: "chat" },
  { id: "cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B", provider: "Meta", icon: "/images/models/meta.svg", mode: "chat" },
  { id: "nim/mistralai/mistral-large-4-1t-a52b", label: "Mistral Large 4", provider: "Mistral", icon: "/images/models/mistral.svg", mode: "chat" },
  { id: "cf/mistralai/mistral-small-3.1-24b-instruct", label: "Mistral Small 3.1", provider: "Mistral", icon: "/images/models/mistral.svg", mode: "chat" },
  { id: "groq/qwen/qwen3.8-27b", label: "Qwen 3.8", provider: "Qwen", icon: "/images/models/qwen.svg", mode: "chat" },
  { id: "cf/qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder", provider: "Qwen", icon: "/images/models/qwen.svg", mode: "chat" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra", provider: "NVIDIA", icon: "/images/models/nvidia-nemotron.svg", mode: "chat" },
  { id: "nvidia/nemotron-3.5-super-vl:free", label: "Nemotron 3.5 Super", provider: "NVIDIA", icon: "/images/models/nvidia-nemotron.svg", mode: "chat" },
  { id: "cf/black-forest-labs/flux-2-dev", label: "FLUX.2 Dev", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/black-forest-labs/flux-2-klein-9b", label: "FLUX.2 Klein 9B", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/black-forest-labs/flux-2-klein-4b", label: "FLUX.2 Klein 4B", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "nim/black-forest-labs/flux.1-schnell", label: "FLUX.1 Schnell", provider: "Black Forest Labs", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/leonardo/lucid-origin", label: "Lucid Origin", provider: "Leonardo", icon: "/images/models/gemini.svg", mode: "image" },
  { id: "cf/leonardo/phoenix-1.0", label: "Phoenix 1.0", provider: "Leonardo", icon: "/images/models/gemini.svg", mode: "image" },
];
