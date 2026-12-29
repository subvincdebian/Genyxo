import type { Text } from "../p02/preferences.ts";

export const ownProviders = [
  {
    id: "openrouter",
    name: "OpenRouter",
    link: "https://openrouter.ai/settings/keys",
  },
  {
    id: "openai",
    name: "OpenAI",
    link: "https://platform.openai.com/api-keys",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    link: "https://platform.claude.com/settings/keys",
  },
  {
    id: "google",
    name: "Google Gemini",
    link: "https://aistudio.google.com/apikey",
  },
] as const;
export const customIds = [
  "custom-1",
  "custom-2",
  "custom-3",
  "custom-4",
  "custom-5",
] as const;
export type CustomProviderId = (typeof customIds)[number];
export type OwnProviderId =
  | (typeof ownProviders)[number]["id"]
  | CustomProviderId;
export type OwnProvider = Readonly<{
  id: OwnProviderId;
  name: string;
  link?: string;
  address?: string;
}>;
export const isCustomProvider = (id: OwnProviderId): id is CustomProviderId =>
  customIds.some((item) => item === id);

export const isOwnModel = (id: string): boolean => id.startsWith("own/");
export const ownModelName = (id: string): string =>
  isOwnModel(id) ? id.split("/").slice(2).join("/") : id;

export function ownKeyProblem(detail: string | null, t: Text): string | null {
  switch (detail) {
    case "This model needs your own API key. Add it in Settings.":
      return t(
        "This model needs your own API key. Add it in Settings.",
        "Этой модели нужен ваш API-ключ. Добавьте его в настройках.",
      );
    case "The provider did not accept your API key, or the key has no access to this model.":
      return t(
        "The provider did not accept your API key, or the key has no access to this model.",
        "Провайдер не принял ваш API-ключ, или у ключа нет доступа к этой модели.",
      );
    case "Your account at the provider is out of funds or quota. Top it up there and try again.":
      return t(
        "Your account at the provider is out of funds or quota. Top it up there and try again.",
        "На вашем счёте у провайдера закончились деньги или квота. Пополните его там и повторите.",
      );
    case "The provider's rate limit for your API key is reached. Try again in a moment.":
      return t(
        "The provider's rate limit for your API key is reached. Try again in a moment.",
        "Достигнут лимит запросов провайдера для вашего API-ключа. Повторите чуть позже.",
      );
    case "This model is not available for your API key. Choose another model.":
      return t(
        "This model is not available for your API key. Choose another model.",
        "Эта модель недоступна для вашего API-ключа. Выберите другую.",
      );
    case "The conversation is too long for this model. Start a new chat or choose another model.":
      return t(
        "The conversation is too long for this model. Start a new chat or choose another model.",
        "Разговор слишком длинный для этой модели. Начните новый чат или выберите другую модель.",
      );
    case "The provider refused the request to this model. Choose another model.":
      return t(
        "The provider refused the request to this model. Choose another model.",
        "Провайдер отклонил запрос к этой модели. Выберите другую.",
      );
    case "The provider is not responding right now. Try again in a moment.":
      return t(
        "The provider is not responding right now. Try again in a moment.",
        "Провайдер сейчас не отвечает. Повторите чуть позже.",
      );
    case "This model cannot see images. Choose another model of yours.":
      return t(
        "This model cannot see images. Choose another model of yours.",
        "Эта модель не видит картинки. Выберите другую свою модель.",
      );
    case "This PDF is a scan without text. Choose a Gemini model to read it.":
      return t(
        "This PDF is a scan without text. Choose a Gemini model to read it.",
        "Этот PDF — скан без текста. Чтобы прочитать его, выберите модель Gemini.",
      );
    case "This address cannot be used. Enter the public HTTPS address of the service's API.":
      return t(
        "This address cannot be used. Enter the public HTTPS address of the service's API.",
        "Этот адрес не подходит. Введите публичный HTTPS-адрес API сервиса.",
      );
    case "This service did not return a list of models. Enter the model names by hand.":
      return t(
        "This service did not return a list of models. Enter the model names by hand.",
        "Сервис не отдал список моделей. Введите названия моделей вручную.",
      );
    case "This does not look like an API key":
      return t(
        "This does not look like an API key",
        "Это не похоже на API-ключ",
      );
    case "This server cannot store API keys yet":
      return t(
        "This server cannot store API keys yet",
        "Этот сервер пока не умеет хранить API-ключи",
      );
    default:
      return null;
  }
}
