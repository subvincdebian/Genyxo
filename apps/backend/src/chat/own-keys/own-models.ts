export const CUSTOM_PROVIDERS = [
  "custom-1",
  "custom-2",
  "custom-3",
  "custom-4",
  "custom-5",
] as const;
export type CustomProvider = (typeof CUSTOM_PROVIDERS)[number];
export const OWN_PROVIDERS = [
  "openrouter",
  "openai",
  "anthropic",
  "google",
  ...CUSTOM_PROVIDERS,
] as const;
export type OwnProvider = (typeof OWN_PROVIDERS)[number];

export interface OwnModelInfo {
  readonly id: string;
  readonly label: string;
  readonly provider: OwnProvider;
  readonly vision: boolean;
  readonly tools: boolean;
  readonly contextTokens: number;
  readonly maxOutput: number;
}

const PREFIX = "own/";
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
const MAX_ID = 120;
const MAX_MODELS = 1000;
const MAX_CONTEXT = 100_000;
const MAX_OUTPUT = 16_000;
const DEFAULT_WINDOW = 128_000;
const CUSTOM_WINDOW = 64_000;
const TOOL_ROOM = 8_000;
const MIN_WINDOW = 16_000;
const OPENAI_CHAT = /^(?:gpt-(?:4o|4\.1|[5-9]|\d{2})|chatgpt-|o\d)/;
const OPENAI_OTHER =
  /audio|realtime|transcribe|tts|image|search|instruct|codex|deep-research|embedding|moderation|live/;
const GEMINI_OTHER =
  /tts|image|embedding|live|audio|robotics|computer-use|translate/;

const CUSTOM_OTHER =
  /embed|rerank|whisper|transcri|tts|speech|audio|moderation|guard|stable-diffusion|flux|dall-e|image-gen|video/i;

export const isCustomProvider = (value: unknown): value is CustomProvider =>
  CUSTOM_PROVIDERS.some((provider) => provider === value);

export const isOwnProvider = (value: unknown): value is OwnProvider =>
  OWN_PROVIDERS.some((provider) => provider === value);

export const isOwnModel = (model: string | undefined): boolean =>
  Boolean(model?.startsWith(PREFIX));

export function parseOwnModel(model: string) {
  const [, provider, ...rest] = model.split("/");
  const id = rest.join("/");
  return isOwnModel(model) && isOwnProvider(provider) && id
    ? { provider, id }
    : null;
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter(isRow) : [];
const textOf = (value: unknown) => (typeof value === "string" ? value : "");
const sizeOf = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
const includes = (value: unknown, item: string) =>
  Array.isArray(value) && value.includes(item);
const supported = (value: unknown) =>
  !isRow(value) || value.supported !== false;

function model(
  provider: OwnProvider,
  remote: string,
  label: string,
  window: number,
  output: number,
  vision: boolean,
  tools: boolean,
): OwnModelInfo | null {
  const id = `${PREFIX}${provider}/${remote}`;
  if (!MODEL_ID.test(remote) || id.length > MAX_ID || window < MIN_WINDOW)
    return null;
  const maxOutput = Math.min(output, MAX_OUTPUT, Math.floor(window / 4));
  return {
    id,
    label: (label.replace(/[\p{Cc}\p{Cf}]/gu, "").trim() || remote).slice(
      0,
      MAX_ID,
    ),
    provider,
    vision,
    tools,
    maxOutput,
    contextTokens: Math.max(
      Math.floor(window / 4),
      Math.min(MAX_CONTEXT, window - maxOutput - TOOL_ROOM),
    ),
  };
}

function customModel(provider: CustomProvider, row: Row) {
  const id = textOf(row.id);
  if (CUSTOM_OTHER.test(id)) return null;
  const inputs = isRow(row.architecture)
    ? row.architecture.input_modalities
    : row.input_modalities;
  return model(
    provider,
    id,
    textOf(row.name) || textOf(row.display_name) || id,
    sizeOf(
      row.context_length,
      sizeOf(row.context_window, sizeOf(row.max_model_len, CUSTOM_WINDOW)),
    ),
    MAX_OUTPUT,
    !Array.isArray(inputs) || inputs.includes("image"),
    true,
  );
}

export const typedModels = (
  provider: CustomProvider,
  names: readonly string[],
): OwnModelInfo[] =>
  [...new Set(names.map((name) => name.trim()).filter(Boolean))].flatMap(
    (id) =>
      model(provider, id, id, CUSTOM_WINDOW, MAX_OUTPUT, true, true) ?? [],
  );

const readers: Record<
  Exclude<OwnProvider, CustomProvider>,
  (row: Row) => OwnModelInfo | null
> = {
  openrouter: (row) => {
    const shape = isRow(row.architecture) ? row.architecture : {};
    const limits = isRow(row.top_provider) ? row.top_provider : {};
    const outputs = shape.output_modalities;
    if (
      Array.isArray(outputs) &&
      (!outputs.includes("text") || outputs.length > 1)
    )
      return null;
    return model(
      "openrouter",
      textOf(row.id),
      textOf(row.name),
      sizeOf(row.context_length, DEFAULT_WINDOW),
      sizeOf(limits.max_completion_tokens, MAX_OUTPUT),
      includes(shape.input_modalities, "image"),
      includes(row.supported_parameters, "tools"),
    );
  },
  openai: (row) => {
    const id = textOf(row.id);
    return OPENAI_CHAT.test(id) && !OPENAI_OTHER.test(id)
      ? model("openai", id, id, DEFAULT_WINDOW, MAX_OUTPUT, true, true)
      : null;
  },
  anthropic: (row) => {
    const abilities = isRow(row.capabilities) ? row.capabilities : {};
    return row.lifecycle === "retired"
      ? null
      : model(
          "anthropic",
          textOf(row.id),
          textOf(row.display_name),
          sizeOf(row.max_input_tokens, DEFAULT_WINDOW),
          sizeOf(row.max_tokens, MAX_OUTPUT),
          supported(abilities.image_input),
          true,
        );
  },
  google: (row) => {
    const id = textOf(row.name).replace(/^models\//, "");
    return id.startsWith("gemini-") &&
      !GEMINI_OTHER.test(id) &&
      includes(row.supportedGenerationMethods, "generateContent")
      ? model(
          "google",
          id,
          textOf(row.displayName),
          sizeOf(row.inputTokenLimit, DEFAULT_WINDOW),
          sizeOf(row.outputTokenLimit, MAX_OUTPUT),
          true,
          true,
        )
      : null;
  },
};

export function readOwnModels(
  provider: OwnProvider,
  body: unknown,
): OwnModelInfo[] {
  const source = isRow(body) ? body : {};
  const found = new Map<string, OwnModelInfo>();
  const list = Array.isArray(body)
    ? body
    : provider === "google"
      ? source.models
      : source.data;
  for (const row of rowsOf(list)) {
    const item = isCustomProvider(provider)
      ? customModel(provider, row)
      : readers[provider](row);
    if (item && !found.has(item.id)) found.set(item.id, item);
  }
  return [...found.values()]
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }))
    .slice(0, MAX_MODELS);
}
