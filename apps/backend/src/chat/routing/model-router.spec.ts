import { readFileSync } from "fs";
import { join } from "path";
import { PricingService } from "../pricing.service";
import {
  nextPick,
  PAID_PICKS,
  routeModel,
  type RouteInput,
} from "./model-router";
import { ModelHealth, wakeAll } from "./model-health";

const costs: Record<string, number> = {
  "anthropic/claude-sonnet-5.6": 40,
  "openai/gpt-6.2-sol": 40,
};
const route = (text: string, extra: Partial<RouteInput> = {}) =>
  routeModel({ text, costOf: (model) => costs[model] ?? 0, ...extra });

describe("routeModel", () => {
  afterEach(wakeAll);

  describe("with credits", () => {
    const pricing = new PricingService();
    const hard =
      "Design and implement a full booking system: database schema, REST API, authentication, tests and deployment. Compare the trade-offs and explain why.";
    const paid = (text: string, extra: Partial<RouteInput> = {}) =>
      routeModel({
        text,
        paid: true,
        balance: 1_000,
        preference: "quality",
        costOf: (model) => pricing.getModelConfig(model)?.cost,
        ...extra,
      });

    it("gives a hard task to the smartest model the balance covers", () => {
      expect(paid(hard).level).toBe("hard");
      expect(paid(hard).model).toBe("anthropic/claude-opus-5.6");
      expect(paid(hard, { balance: 45 }).model).toBe(
        "anthropic/claude-sonnet-5.6",
      );
      expect(paid(hard, { preference: "economy" }).cost).toBe(5);
    });

    it("stays free without credits, consent or need", () => {
      for (const pick of [
        paid(hard, { balance: 4 }),
        paid(hard, { balance: undefined }),
        paid(hard, { paid: false }),
        paid("Hi"),
        paid(hard, { mode: "research" }),
        paid(hard, { files: [{ mime_type: "application/pdf" }] }),
      ]) {
        expect(pick.cost).toBe(0);
        expect(pick.shortfall).toBeUndefined();
      }
    });

    it("falls back to free models when the paid one fails", () => {
      const pick = paid(hard);
      const next = nextPick(pick, new Set([pick.model]))!;
      expect(pricing.getCost(next)).toBe(0);
    });

    it("never spends more than the menu promises", () => {
      const site = readFileSync(
        join(__dirname, "../../../../web/src/fsd/entities/chat-model/index.ts"),
        "utf8",
      );
      for (const [preference, levels] of Object.entries(PAID_PICKS)) {
        const most = Number(
          new RegExp(`AUTO_CREDITS = .*?${preference}: (\\d+)`).exec(site)?.[1],
        );
        const prices = Object.values(levels)
          .flat()
          .map((model) => pricing.getCost(model));
        expect([preference, Math.max(...prices)]).toEqual([preference, most]);
        expect(Math.min(...prices)).toBeGreaterThan(0);
      }
    });
  });

  it("sends code to the strongest free coder", () => {
    const pick = route(
      "Why does this TypeScript function throw?\n```ts\nconst a = b!;\n```",
    );
    expect(pick.category).toBe("code");
    expect(pick.level).toBe("medium");
    expect(pick.model).toBe("google/gemini-3-flash-preview");
    expect(pick.cost).toBe(0);
  });

  it("sends current events to Gemini with web search", () => {
    const pick = route(
      "What are the latest news about the Mars mission today?",
    );
    expect(pick.category).toBe("search");
    expect(pick.model).toMatch(/^google\/gemini/);
    expect(pick.search).toBe(true);
  });

  it("sends image requests to a free FLUX model, in Russian too", () => {
    expect(route("Draw a picture of a cat astronaut").model).toBe(
      "nim/black-forest-labs/flux.1-schnell",
    );
    expect(route("Нарисуй кота в космосе").model).toMatch(/flux/);
  });

  it("answers short questions with the free fast model", () => {
    const pick = route("hi, how are you?");
    expect(pick.category).toBe("quick");
    expect(pick.model).toBe("google/gemini-3.5-flash-lite");
    expect(pick.cost).toBe(0);
  });

  it("reads attached PDFs with Gemini", () => {
    const pick = route("What does this say?", {
      files: [{ mime_type: "application/pdf" }],
    });
    expect(pick.category).toBe("files");
    expect(pick.model).toMatch(/^google\/gemini-3/);
  });

  it("never needs credits: every Auto pick is free", () => {
    for (const text of [
      "Refactor this python function to be faster",
      "Generate an image of a sunset logo",
      "Write an essay about the sea",
      "Solve 2x + 3 = 11 step by step",
    ]) {
      const pick = route(text, { balance: 0 });
      expect(pick.cost).toBe(0);
      expect(pick.shortfall).toBeFalsy();
    }
  });

  it("follows the quality preference", () => {
    expect(
      route("Write an essay about the sea", { preference: "quality" }).model,
    ).toBe("google/gemini-3.6-flash");
    expect(route("hi, what's up?", { preference: "economy" }).model).toBe(
      "groq/openai/gpt-oss-20b",
    );
  });

  it("gives a hard question to the smartest model and an easy one to a fast one", () => {
    const hard =
      "Prove step by step that the algorithm below always terminates and explain in depth every trade-off you had to make on the way to the final version of it, please";
    expect(route(hard).model).toBe("google/gemini-3.8-flash");
    expect(route("Столица Франции?").model).toBe(
      "google/gemini-3.5-flash-lite",
    );
  });

  it("passes over a model whose limit is used up", () => {
    new ModelHealth().failed(
      "google/gemini-3.5-flash-lite",
      Object.assign(new Error("GenerateRequestsPerDayPerProject"), {
        status: 429,
      }),
    );
    const pick = route("Столица Франции?");
    expect(pick.model).toBe("google/gemini-3.1-flash-lite");
    expect(nextPick(pick, new Set([pick.model]))).toBe(
      "groq/openai/gpt-oss-20b",
    );
    expect(nextPick(pick, new Set([pick.model]), false, true)).toBe(
      "google/gemini-3-flash-preview",
    );
  });

  it("is deterministic for the preview and the send", () => {
    const text = "Solve 2x + 3 = 11 step by step";
    expect(route(text)).toEqual(route(text));
  });
});
