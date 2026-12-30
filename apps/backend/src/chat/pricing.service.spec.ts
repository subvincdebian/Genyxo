import { readFileSync } from "fs";
import { join } from "path";
import { currentModel, ModelType, PricingService } from "./pricing.service";
import { labelOf } from "./routing/model-router";
import { QUALITY } from "./routing/fallback";
import { spendLimit } from "./routing/spend-guard";

const RETIRED = [
  "google/gemini-3.5-flash",
  "google/gemini-2.5-pro",
  "anthropic/claude-fable-5",
  "anthropic/claude-opus-5",
  "anthropic/claude-sonnet-4.6",
  "openai/gpt-6-astra",
  "anthropic/claude-opus-5.5",
  "openai/gpt-6.2-astra",
  "openai/gpt-5.1",
  "openai/gpt-4o-mini",
];

describe("PricingService", () => {
  const pricing = new PricingService();

  it("returns model config and cost for known models", () => {
    expect(pricing.getModelConfig("openai/gpt-6.2-sol")).toEqual({
      cost: 40,
      type: ModelType.TEXT,
      usd: { input: 2, output: 10 },
    });
    expect(pricing.getCost("google/gemini-3.8-flash")).toBe(0);
  });

  it("covers a long answer after fees, referral rewards and a margin", () => {
    const paid = pricing.listModels().filter(({ cost, type }) => {
      return cost > 0 && type === ModelType.TEXT;
    });
    expect(paid.length).toBeGreaterThan(10);
    for (const { id, cost } of paid) {
      const usd = pricing.getModelConfig(id)!.usd!;
      const spent = (20_000 * usd.input + 8_000 * usd.output) / 1_000_000;
      expect([id, spendLimit(cost) >= spent]).toEqual([id, true]);
    }
  });

  it("offers only the newest version of each paid line", () => {
    const site = readFileSync(
      join(__dirname, "../../../web/src/fsd/entities/chat-model/index.ts"),
      "utf8",
    );
    const lines = [...site.matchAll(/\bchat\("[^"]+", "([^"]+)", \d+\)/g)].map(
      ([, label]) =>
        label
          .replace(/[-\s]?[VK]?\d+(?:\.\d+)*/g, "")
          .replace(/\s+/g, " ")
          .trim(),
    );
    expect(lines.length).toBeGreaterThan(25);
    expect(lines).toContain("Claude Opus");
    expect(lines.filter((line, at) => lines.indexOf(line) !== at)).toEqual([]);
  });

  it("never charges more for a retired model's successor", () => {
    expect(pricing.getCost("anthropic/claude-opus-5.5")).toBe(75);
    expect(pricing.getCost("anthropic/claude-sonnet-5.5")).toBe(40);
    expect(pricing.getCost("openai/gpt-6.2-astra")).toBe(150);
  });

  it("answers for a retired model with its successor", () => {
    for (const id of RETIRED) {
      const next = currentModel(id);
      expect(next).not.toBe(id);
      expect(pricing.getModelConfig(id)).toBe(pricing.getModelConfig(next));
      expect(labelOf(next)).not.toBe(next);
    }
  });

  it("knows every model of the reserve chain", () => {
    for (const id of QUALITY)
      expect([id, pricing.getModelConfig(id)?.cost]).toEqual([id, 0]);
  });

  it("offers the same models and prices as the site", () => {
    const site = readFileSync(
      join(__dirname, "../../../web/src/fsd/entities/chat-model/index.ts"),
      "utf8",
    );
    const rows = [
      ...site.matchAll(
        /\b(?:chat|image)\("([^"]+\/[^"]+)", "([^"]+)"(?:, (\d+))?\)/g,
      ),
    ];
    expect(rows.length).toBeGreaterThan(30);
    for (const [, id, label, price] of rows) {
      const credits = Number(price ?? 0);
      expect([id, credits, label]).toEqual([
        id,
        pricing.getModelConfig(id)?.cost,
        labelOf(id),
      ]);
      expect(currentModel(id)).toBe(id);
    }
  });

  it.each([
    "constructor",
    "toString",
    "valueOf",
    "__proto__",
    "hasOwnProperty",
    "unknown/model",
  ])(
    "returns undefined and 0 cost for prototype property or unknown model %s",
    (modelId) => {
      expect(pricing.getModelConfig(modelId)).toBeUndefined();
      expect(pricing.getCost(modelId)).toBe(0);
    },
  );
});
