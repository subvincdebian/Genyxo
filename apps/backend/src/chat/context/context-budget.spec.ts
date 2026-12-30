import { contextBudget, keepRecent } from "./context-budget";
import { PricingService } from "../pricing.service";

describe("context budget", () => {
  it("gives free models room, paid ones a fixed size and small ones their own", () => {
    expect(contextBudget("google/gemini-3.8-flash", 0)).toBe(100_000);
    expect(contextBudget("nvidia/nemotron-3.5-super-vl:free", 0)).toBe(100_000);
    expect(contextBudget("anthropic/claude-opus-5.6", 75)).toBe(20_000);
    expect(contextBudget("groq/openai/gpt-oss-120b", 0)).toBe(18_000);
    expect(contextBudget("cf/meta/llama-3.3-70b-instruct-fp8-fast", 0)).toBe(
      18_000,
    );
  });

  it("never gives a paid model more than the priced size", () => {
    const pricing = new PricingService();
    for (const model of ["anthropic/claude-opus-5.6", "openai/gpt-6.3-astra"]) {
      const cost = pricing.getModelConfig(model)?.cost ?? 1;
      expect(contextBudget(model, cost)).toBeLessThanOrEqual(20_000);
    }
  });

  it("always keeps the latest item, even an oversized one", () => {
    const size = (value: number) => value;
    expect(keepRecent([5, 5, 5], size, 10)).toEqual({
      older: [5],
      recent: [5, 5],
    });
    expect(keepRecent([5, 50], size, 10)).toEqual({ older: [5], recent: [50] });
    expect(keepRecent([], size, 10)).toEqual({ older: [], recent: [] });
  });
});
