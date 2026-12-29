"use client";
import { useEffect, useMemo, useState } from "react";

export const OWN_PROVIDERS = [
  {
    id: "openrouter",
    name: "OpenRouter",
    icon: null,
    link: "https://openrouter.ai/settings/keys",
  },
  {
    id: "openai",
    name: "OpenAI",
    icon: "/images/models/openai.svg",
    link: "https://platform.openai.com/api-keys",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    icon: "/images/models/claude-ai.svg",
    link: "https://platform.claude.com/settings/keys",
  },
  {
    id: "google",
    name: "Google Gemini",
    icon: "/images/models/gemini.svg",
    link: "https://aistudio.google.com/apikey",
  },
] as const;
const CUSTOM_IDS = ["custom-1", "custom-2", "custom-3", "custom-4", "custom-5"] as const;
export type CustomProviderId = (typeof CUSTOM_IDS)[number];
export type OwnProviderId =
  | (typeof OWN_PROVIDERS)[number]["id"]
  | CustomProviderId;
export const isCustomProvider = (id: OwnProviderId): id is CustomProviderId =>
  CUSTOM_IDS.some((item) => item === id);
export const freeProvider = (keys: OwnKeys) =>
  CUSTOM_IDS.find((id) => !keys.items.some((item) => item.provider === id));
export type OwnModel = Readonly<{
  id: string;
  label: string;
  provider: OwnProviderId;
}>;
export type OwnKeys = Readonly<{
  items: readonly Readonly<{
    provider: OwnProviderId;
    hint: string;
    addedAt: string;
    name?: string;
    address?: string;
  }>[];
  models: readonly OwnModel[];
}>;

export const OWN_KEYS_PATH = "chat/workspace/own-keys";
const CHANGED = "genyxo:own-keys";
const SESSION = "genyxo:session";
const NONE: OwnKeys = { items: [], models: [] };

const PROBLEMS: Readonly<Record<string, string>> = {
  "This model needs your own API key. Add it in Settings.": "missing",
  "The provider did not accept your API key, or the key has no access to this model.":
    "rejected",
  "Your account at the provider is out of funds or quota. Top it up there and try again.":
    "funds",
  "The provider's rate limit for your API key is reached. Try again in a moment.":
    "limit",
  "This model is not available for your API key. Choose another model.": "model",
  "The conversation is too long for this model. Start a new chat or choose another model.":
    "too_long",
  "The provider refused the request to this model. Choose another model.":
    "refused",
  "The provider is not responding right now. Try again in a moment.":
    "unavailable",
  "This model cannot see images. Choose another model of yours.": "images",
  "This PDF is a scan without text. Choose a Gemini model to read it.": "scan",
  "This address cannot be used. Enter the public HTTPS address of the service's API.":
    "address",
  "This service did not return a list of models. Enter the model names by hand.":
    "list",
  "This does not look like an API key": "format",
  "This server cannot store API keys yet": "storage",
};

export function ownKeyProblem(
  message: string,
  t: (key: string, fallback: string) => string,
) {
  const key = PROBLEMS[message];
  return key ? t(`account.own_key_problem_${key}`, message) : message;
}

export const isOwnModel = (id: string) => id.startsWith("own/");
export const ownModelName = (id: string) =>
  isOwnModel(id) ? id.split("/").slice(2).join("/") : id;

export function announceOwnKeys(keys: OwnKeys) {
  document.dispatchEvent(new CustomEvent(CHANGED, { detail: keys }));
}

export function useOwnModels(): readonly (OwnModel & { service: string })[] {
  const [keys, setKeys] = useState<OwnKeys>(NONE);
  useEffect(() => {
    let request: AbortController | null = null;
    let loaded = "";
    const load = () => {
      const token = localStorage.getItem("authToken") ?? "";
      if (token === loaded) return;
      loaded = token;
      request?.abort();
      setKeys(NONE);
      if (!token) return;
      const current = new AbortController();
      request = current;
      fetch(`/api/${OWN_KEYS_PATH}`, {
        cache: "no-store",
        signal: current.signal,
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((response) => (response.ok ? response.json() : NONE))
        .then((data: Partial<OwnKeys>) => {
          if (!current.signal.aborted && Array.isArray(data?.models))
            setKeys({ items: data.items ?? [], models: data.models });
        })
        .catch(() => undefined);
    };
    const receive = (event: Event) => {
      request?.abort();
      setKeys((event as CustomEvent<OwnKeys>).detail);
    };
    queueMicrotask(load);
    document.addEventListener(SESSION, load);
    document.addEventListener(CHANGED, receive);
    return () => {
      request?.abort();
      document.removeEventListener(SESSION, load);
      document.removeEventListener(CHANGED, receive);
    };
  }, []);
  return useMemo(
    () =>
      keys.models.map((model) => ({
        ...model,
        service:
          OWN_PROVIDERS.find(({ id }) => id === model.provider)?.name ??
          keys.items.find(({ provider }) => provider === model.provider)
            ?.name ??
          model.provider,
      })),
    [keys],
  );
}
