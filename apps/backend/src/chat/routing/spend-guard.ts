import { PACKS, REFERRAL_REWARDS } from "../../payment/packs";

const PAYMENT_FEE = 0.01;
const PROVIDER_FEE = 0.055;
const SPEND_SHARE = 0.86;
const CACHE_WRITE = 1.25;
const IMAGE_TOKENS = 5_000;
const MIN_ANSWER = 1_024;
const LAST_ANSWER = 1_500;
const TOOL_ROUND = 3_000;
const USEFUL_STEP = 2_000;

export interface Price {
  input: number;
  output: number;
}

export interface Ledger {
  usd: number;
}

export class OverBudget extends Error {
  constructor(model: string) {
    super(`${model} cannot take a request this long for its price`);
    this.name = "OverBudget";
  }
}

export const CREDIT_REVENUE =
  (Math.min(
    ...Object.entries(PACKS).map(
      ([id, { price, credits }]) =>
        (price - (REFERRAL_REWARDS[Number(id)] ?? 0)) / credits,
    ),
  ) *
    (1 - PAYMENT_FEE)) /
  (1 + PROVIDER_FEE);

export const spendLimit = (credits: number) =>
  credits * CREDIT_REVENUE * SPEND_SHARE;

export const creditsFor = (usd: number) => Math.ceil(usd / CREDIT_REVENUE);

export const priceCap = (price: Price) => ({
  provider: { max_price: { prompt: price.input, completion: price.output } },
});

export const guarded = (model: string, price: Price): Price => ({
  input: price.input * (model.startsWith("anthropic/") ? CACHE_WRITE : 1),
  output: price.output,
});

export function roughTokens(value: unknown): number {
  if (typeof value === "string") {
    if (value.startsWith("data:image/")) return IMAGE_TOKENS;
    let wide = 0;
    for (let index = 0; index < value.length; index++)
      if (value.charCodeAt(index) > 127) wide++;
    return Math.ceil((value.length - wide) / 3.2 + wide / 1.8);
  }
  if (Array.isArray(value))
    return value.reduce<number>((sum, item) => sum + roughTokens(item) + 2, 0);
  if (value && typeof value === "object")
    return Object.entries(value).reduce(
      (sum, [key, item]) => sum + roughTokens(key) + roughTokens(item) + 1,
      4,
    );
  return 1;
}

export function clipTokens(text: string, tokens: number): string {
  if (roughTokens(text) <= tokens) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (roughTokens(text.slice(0, middle)) <= tokens) low = middle;
    else high = middle - 1;
  }
  return text.slice(0, low);
}

export function paidRoom(input: {
  price: Price;
  budgetUsd: number;
  spentUsd: number;
  inputTokens: number;
  limit: number;
  tools?: boolean;
}): { maxTokens: number; last: boolean; over: boolean } {
  const { price, budgetUsd, spentUsd, inputTokens, limit } = input;
  const left =
    (budgetUsd - spentUsd) * 1_000_000 - Math.max(0, inputTokens) * price.input;
  const room = Math.floor(left / price.output);
  const withTools = input.tools
    ? Math.floor(
        (left -
          (inputTokens + TOOL_ROUND) * price.input -
          LAST_ANSWER * price.output) /
          (price.input + price.output),
      )
    : room;
  const last = withTools < USEFUL_STEP;
  return {
    maxTokens: Math.min(limit, Math.max(1, last ? room : withTools)),
    last,
    over: room < Math.min(limit, MIN_ANSWER),
  };
}

export function toolRoom(input: {
  price: Price;
  budgetUsd: number;
  spentUsd: number;
  inputTokens: number;
}): number {
  const { price, budgetUsd, spentUsd, inputTokens } = input;
  return Math.max(
    0,
    Math.floor(
      ((budgetUsd - spentUsd) * 1_000_000 - LAST_ANSWER * price.output) /
        price.input,
    ) - inputTokens,
  );
}
