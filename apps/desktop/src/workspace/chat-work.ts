import type { Message } from "./chat-state.ts";
import { isHidden, workSteps } from "./chat-summary.ts";
import { readBrowserSteps } from "./browser-agent.ts";
import { parseReply } from "./code-agent.ts";

export type Turn =
  | Readonly<{ kind: "user"; message: Message }>
  | Readonly<{
      kind: "answer";
      key: string;
      message: Message;
      earlier: readonly Message[];
      asked: string | null;
      spent: number;
    }>;

const passed = (from: string | null, to: string | null) => {
  const span = Date.parse(to ?? "") - Date.parse(from ?? "");
  return span > 0 ? span : 0;
};

export function groupTurns(messages: readonly Message[]): readonly Turn[] {
  const turns: Turn[] = [];
  let run: Message[] = [];
  let spent = 0;
  let asked: string | null = null;
  const close = () => {
    const message = run.at(-1);
    if (message)
      turns.push({
        kind: "answer",
        key: run[0].key,
        message,
        earlier: run.slice(0, -1),
        asked,
        spent,
      });
    run = [];
    spent = 0;
  };
  for (const message of messages) {
    if (message.role === "assistant") {
      run.push(message);
      spent += passed(asked, message.at);
      continue;
    }
    if (!isHidden(message)) {
      close();
      turns.push({ kind: "user", message });
    }
    asked = message.at;
  }
  close();
  return turns;
}

export const countSteps = (messages: readonly Message[]): number =>
  messages.reduce(
    (total, message) =>
      total +
      workSteps(message).length +
      (message.status === "waiting" || message.status === "streaming"
        ? 0
        : parseReply(message.text).actions.length ||
          readBrowserSteps(message.text).length),
    0,
  );

export const sameMessages = (
  left: readonly Message[],
  right: readonly Message[],
) =>
  left.length === right.length &&
  left.every((message, index) => message === right[index]);

const units: Readonly<Record<string, readonly string[]>> = {
  en: ["s", "min", "h"],
  ru: ["с", "мин", "ч"],
  uk: ["с", "хв", "год"],
  es: ["s", "min", "h"],
  de: ["Sek.", "Min.", "Std."],
  fr: ["s", "min", "h"],
};
export function spentTime(milliseconds: number, lang: string): string {
  const total = Math.max(1, Math.round(milliseconds / 1_000));
  const [second, minute, hour] = units[lang] ?? units.en;
  if (total < 60) return `${total} ${second}`;
  const minutes = Math.floor(total / 60);
  if (minutes >= 60)
    return `${Math.floor(minutes / 60)} ${hour} ${minutes % 60} ${minute}`;
  return total % 60
    ? `${minutes} ${minute} ${total % 60} ${second}`
    : `${minutes} ${minute}`;
}

type Forms = Readonly<
  Record<string, Partial<Record<Intl.LDMLPluralRule, string>>>
>;
const wordFor = (forms: Forms, count: number, lang: string) => {
  const known = forms[lang] ? lang : "en";
  const form = new Intl.PluralRules(known).select(count);
  return forms[known][form] ?? forms[known].other;
};
const steps: Forms = {
  en: { one: "step", other: "steps" },
  ru: { one: "шаг", few: "шага", many: "шагов" },
  uk: { one: "крок", few: "кроки", many: "кроків" },
  es: { one: "paso", other: "pasos" },
  de: { one: "Schritt", other: "Schritte" },
  fr: { one: "étape", other: "étapes" },
};
const credits: Forms = {
  en: { one: "credit", other: "credits" },
  ru: { one: "кредит", few: "кредита", many: "кредитов" },
  uk: { one: "кредит", few: "кредити", many: "кредитів" },
  es: { one: "crédito", other: "créditos" },
  de: { one: "Credit", other: "Credits" },
  fr: { one: "crédit", other: "crédits" },
};
export const stepCount = (count: number, lang: string) =>
  `${count} ${wordFor(steps, count, lang)}`;
const requests: Forms = {
  en: { one: "request", other: "requests" },
  ru: { one: "запрос", few: "запроса", many: "запросов" },
  uk: { one: "запит", few: "запити", many: "запитів" },
  es: { one: "petición", other: "peticiones" },
  de: { one: "Anfrage", other: "Anfragen" },
  fr: { one: "requête", other: "requêtes" },
};
export const requestWord = (count: number, lang: string) =>
  wordFor(requests, count, lang);
export const creditWord = (count: number, lang: string) =>
  wordFor(credits, count, lang);
