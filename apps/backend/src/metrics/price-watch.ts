import type { ModelConfig } from "../chat/pricing.service";
import { spendLimit } from "../chat/routing/spend-guard";

const DAY = 86_400_000;
const LEAVES_SOON = 45 * DAY;
const FRESH = 45 * DAY;
const SMART = 40;
const LONG_REQUEST = { input: 20_000, output: 8_000 };
const CREDIT_STEP = 5;

export interface ListedModel {
  id: string;
  created: number;
  input: number;
  output: number;
  score: number | null;
  expires: string | null;
}

export type OurModel = ModelConfig & { id: string };
type Price = { input: number; output: number };

export type FindingKind =
  "gone" | "leaving" | "dearer" | "cheaper" | "newer" | "fresh";

export interface PriceFinding {
  kind: FindingKind;
  model: string;
  replaces?: string;
  until?: string;
  ours?: Price;
  now?: Price;
  credits?: number;
  advised?: number;
  score?: number;
}

export const URGENT: ReadonlySet<FindingKind> = new Set([
  "gone",
  "leaving",
  "dearer",
]);

const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const perMillion = (value: unknown) =>
  Math.round(Number(value ?? NaN) * 1e9) / 1e3;

export function readCatalogue(body: unknown): ListedModel[] {
  const list = isRow(body) && Array.isArray(body.data) ? body.data : [];
  return list.filter(isRow).flatMap((row) => {
    const pricing = isRow(row.pricing) ? row.pricing : {};
    const input = perMillion(pricing.prompt);
    const output = perMillion(pricing.completion);
    if (typeof row.id !== "string" || !(input >= 0) || !(output >= 0))
      return [];
    const marks = isRow(row.benchmarks) ? row.benchmarks : {};
    const analysis = isRow(marks.artificial_analysis)
      ? marks.artificial_analysis
      : {};
    const score = Number(analysis.intelligence_index);
    return [
      {
        id: row.id,
        created: Number(row.created) * 1000 || 0,
        input,
        output,
        score: score > 0 ? score : null,
        expires:
          typeof row.expiration_date === "string" ? row.expiration_date : null,
      },
    ];
  });
}

export function creditsNeeded({ input, output }: Price): number {
  const usd =
    (LONG_REQUEST.input * input + LONG_REQUEST.output * output) / 1_000_000;
  let credits = CREDIT_STEP;
  while (spendLimit(credits) < usd) credits += CREDIT_STEP;
  return credits;
}

const vendorOf = (id: string) => id.split("/")[0];
const lineOf = (id: string) =>
  `${vendorOf(id)}/${id
    .slice(id.indexOf("/") + 1)
    .replace(/(?:^|-)[vk]?\d+(?:\.\d+)*(?=-|$)/g, "-")
    .replace(/\d+(?:\.\d+)*/g, "")
    .replace(/-(?:preview|latest)$/, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")}`;

export function comparePrices(
  listed: readonly ListedModel[],
  ours: readonly OurModel[],
  now = Date.now(),
): PriceFinding[] {
  const byId = new Map(listed.map((model) => [model.id, model]));
  const known = new Set(ours.map(({ id }) => id));
  const found: PriceFinding[] = [];
  const lines = new Map<string, ListedModel>();
  const vendors = new Set<string>();
  for (const { id, cost, usd } of ours) {
    const model = byId.get(id);
    if (!model) {
      found.push({ kind: "gone", model: id, credits: cost });
      continue;
    }
    const price = { input: model.input, output: model.output };
    if (model.expires && new Date(model.expires).getTime() - now < LEAVES_SOON)
      found.push({
        kind: "leaving",
        model: id,
        until: model.expires,
        credits: cost,
      });
    const paid = usd ?? { input: 0, output: 0 };
    if (price.input > paid.input || price.output > paid.output)
      found.push({
        kind: "dearer",
        model: id,
        ours: paid,
        now: price,
        credits: cost,
        advised: creditsNeeded(price),
      });
    else if (cost > 0 && creditsNeeded(price) < cost * 0.8)
      found.push({
        kind: "cheaper",
        model: id,
        ours: paid,
        now: price,
        credits: cost,
        advised: creditsNeeded(price),
      });
    if (cost > 0) {
      vendors.add(vendorOf(id));
      const line = lineOf(id);
      const newest = lines.get(line);
      if (!newest || newest.created < model.created) lines.set(line, model);
    }
  }
  for (const model of listed) {
    if (known.has(model.id) || model.id.includes(":") || !model.output)
      continue;
    const before = lines.get(lineOf(model.id));
    const fresh =
      vendors.has(vendorOf(model.id)) &&
      now - model.created < FRESH &&
      (model.score ?? 0) >= SMART;
    const newer = before && model.created > before.created;
    if (!newer && (before || !fresh)) continue;
    const price = { input: model.input, output: model.output };
    found.push({
      kind: newer ? "newer" : "fresh",
      model: model.id,
      ...(newer ? { replaces: before.id } : {}),
      now: price,
      advised: creditsNeeded(price),
      ...(model.score ? { score: model.score } : {}),
    });
  }
  const order: FindingKind[] = [
    "gone",
    "dearer",
    "leaving",
    "newer",
    "cheaper",
    "fresh",
  ];
  return found.sort(
    (a, b) =>
      order.indexOf(a.kind) - order.indexOf(b.kind) ||
      a.model.localeCompare(b.model),
  );
}
