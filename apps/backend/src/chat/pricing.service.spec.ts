import { PricingService, ModelType } from "./pricing.service";

describe("PricingService", () => {
  const pricing = new PricingService();

  it("returns model config and cost for known models", () => {
    expect(pricing.getModelConfig("openai/gpt-4o")).toEqual({
      cost: 40,
      type: ModelType.TEXT,
    });
    expect(pricing.getCost("openai/gpt-4o")).toBe(40);
    expect(pricing.getCost("google/gemini-3.5-flash")).toBe(0);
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
