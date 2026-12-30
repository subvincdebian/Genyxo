import { PricingService, ModelType } from "../pricing.service";
import {
  clipTokens,
  creditsFor,
  CREDIT_REVENUE,
  guarded,
  paidRoom,
  roughTokens,
  spendLimit,
  toolRoom,
} from "./spend-guard";

const pricing = new PricingService();
const paid = pricing
  .listModels()
  .filter(({ cost, type }) => cost > 0 && type === ModelType.TEXT);

describe("spend guard", () => {
  it("counts fees and referral rewards in what a credit brings", () => {
    expect(CREDIT_REVENUE).toBeGreaterThan(0.0035);
    expect(CREDIT_REVENUE).toBeLessThan(0.0045);
    expect(creditsFor(0)).toBe(0);
    expect(creditsFor(CREDIT_REVENUE * 1.5)).toBe(2);
  });

  it.each(paid.map(({ id }) => id))(
    "never lets %s cost more than its credits bring",
    (id) => {
      const { cost, usd } = pricing.getModelConfig(id)!;
      const price = guarded(id, usd!);
      const budgetUsd = spendLimit(cost);
      for (const question of [200, 5_000, 20_000, 60_000, 300_000])
        for (const found of [0, 4_000, 40_000]) {
          let spentUsd = 0;
          let inputTokens = question;
          let answered = false;
          for (let step = 0; step < 30; step++) {
            const room = paidRoom({
              price,
              budgetUsd,
              spentUsd,
              inputTokens,
              limit: 12_000,
              tools: true,
            });
            if (room.over) break;
            spentUsd +=
              (inputTokens * price.input + room.maxTokens * price.output) / 1e6;
            inputTokens += room.maxTokens;
            answered = room.last;
            if (room.last) break;
            inputTokens += Math.min(
              found,
              toolRoom({ price, budgetUsd, spentUsd, inputTokens }),
            );
          }
          expect(spentUsd).toBeLessThanOrEqual(budgetUsd);
          if (question <= 5_000) expect(answered).toBe(true);
        }
    },
  );

  it("counts pictures, Cyrillic and nested requests", () => {
    expect(roughTokens(`data:image/png;base64,${"A".repeat(90_000)}`)).toBe(
      5_000,
    );
    expect(roughTokens("привет".repeat(100))).toBeGreaterThan(
      roughTokens("privet".repeat(100)),
    );
    expect(
      roughTokens([{ role: "user", content: "a".repeat(320) }]),
    ).toBeGreaterThanOrEqual(100);
  });

  it("clips a long result to the room left", () => {
    const text = "слово ".repeat(5_000);
    const cut = clipTokens(text, 500);
    expect(roughTokens(cut)).toBeLessThanOrEqual(500);
    expect(roughTokens(cut)).toBeGreaterThan(450);
    expect(clipTokens("short", 500)).toBe("short");
  });
});
