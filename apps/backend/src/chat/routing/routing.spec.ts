import { levelOf } from "./difficulty";
import { effortOf, geminiThinking, openAiThinking } from "./effort";
import {
  failureReason,
  isResting,
  ModelHealth,
  restFor,
  wakeAll,
} from "./model-health";
import { paidRoom } from "./spend-guard";

const failure = (status: number, message = "x") =>
  Object.assign(new Error(message), { status });

describe("difficulty", () => {
  it.each([
    ["hi", "easy"],
    ["Сколько будет 2+2?", "easy"],
    ["Яка столиця Франції?", "easy"],
    ["Напиши подробное сравнение архитектур", "medium"],
    ["Refactor this\n```ts\nconst a = 1;\n```", "hard"],
    ["a ".repeat(1_400), "hard"],
  ])("rates %j as %s", (text, level) => expect(levelOf({ text })).toBe(level));

  it("treats an agent task as hard and a file as at least medium", () => {
    expect(levelOf({ text: "do it", mode: "agent" })).toBe("hard");
    expect(levelOf({ text: "ok", files: 1 })).toBe("medium");
  });
});

describe("thinking effort", () => {
  it("follows the preference and stays inside what a model accepts", () => {
    expect(effortOf("easy", "economy")).toBe("minimal");
    expect(effortOf("hard", "quality")).toBe("high");
    expect(effortOf("hard", undefined)).toBeUndefined();
    expect(geminiThinking("gemini-3.8-flash", "minimal")).toEqual({
      includeThoughts: true,
      thinkingLevel: "low",
    });
    expect(geminiThinking("gemma-4-31b-it", "low")).toEqual({
      includeThoughts: true,
    });
    expect(openAiThinking("groq/openai/gpt-oss-20b", "minimal")).toEqual({
      reasoning_effort: "low",
    });
    expect(openAiThinking("groq/qwen/qwen3.8-27b", "low")).toEqual({});
  });
});

describe("model health", () => {
  beforeEach(wakeAll);

  it("tells the reasons apart", () => {
    expect(failureReason(failure(429, "quota PerDay reached"))).toBe(
      "day_limit",
    );
    expect(failureReason(failure(429, "slow down"))).toBe("minute_limit");
    expect(failureReason(failure(503))).toBe("overloaded");
    expect(failureReason(failure(400))).toBe("rejected");
    expect(failureReason(failure(404))).toBe("missing");
  });

  it("rests a model as long as its reason asks", () => {
    const now = Date.parse("2026-12-30T20:00:00Z");
    expect(
      restFor("google/gemini-3.6-flash", "day_limit", undefined, now),
    ).toBe(12 * 3_600_000);
    expect(
      restFor("groq/openai/gpt-oss-20b", "day_limit", undefined, now),
    ).toBe(4 * 3_600_000);
    expect(
      restFor("x", "minute_limit", new Error("Please try again in 1m30s")),
    ).toBe(90_000);
    expect(restFor("x", "rejected")).toBe(0);
  });

  it("rests every free OpenRouter model when their shared day is over", () => {
    new ModelHealth().failed(
      "z-ai/glm-5.3:free",
      failure(429, "Rate limit exceeded: free-models-per-day"),
    );
    expect(isResting("prime-intellect/intellect-4:free")).toBe(true);
    expect(isResting("google/gemini-3.6-flash")).toBe(false);
  });

  it("shares rests between servers and wakes a model that answered", async () => {
    let saved: unknown = { "google/gemini-3.6-flash": Date.now() + 60_000 };
    const health = new ModelHealth({
      get: async () => saved,
      set: async (_key: string, value: unknown) => void (saved = value),
    } as never);
    await health.sync();
    expect(isResting("google/gemini-3.6-flash")).toBe(true);
    health.answered("google/gemini-3.6-flash");
    expect(isResting("google/gemini-3.6-flash")).toBe(false);
    expect(saved).toEqual({});
  });

  it("reads the limits left from the headers", () => {
    const headers = new Headers({
      "x-ratelimit-remaining-tokens": "100",
      "x-ratelimit-reset-tokens": "7.66s",
    });
    new ModelHealth().limits("groq/openai/gpt-oss-120b", headers);
    expect(isResting("groq/openai/gpt-oss-120b")).toBe(true);
    expect(isResting("groq/openai/gpt-oss-120b", Date.now() + 9_000)).toBe(
      false,
    );
  });
});

describe("paid answers", () => {
  const price = { input: 4, output: 20 };
  it("leave the full room at first and end the work before the credits run out", () => {
    const start = {
      price,
      budgetUsd: 0.36,
      inputTokens: 20_000,
      limit: 12_000,
    };
    expect(paidRoom({ ...start, spentUsd: 0 })).toEqual({
      maxTokens: 12_000,
      last: false,
      over: false,
    });
    expect(paidRoom({ ...start, spentUsd: 0.2 })).toEqual({
      maxTokens: expect.closeTo(4_000, -1),
      last: false,
      over: false,
    });
    expect(paidRoom({ ...start, spentUsd: 1 })).toEqual({
      maxTokens: 1,
      last: true,
      over: true,
    });
  });
});
