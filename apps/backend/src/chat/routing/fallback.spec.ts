import { ForbiddenException } from "@nestjs/common";
import {
  canAskAnother,
  EmptyReplyError,
  firstReply,
  nextReserve,
  QUALITY,
  reserveRoute,
} from "./fallback";

describe("reserve models", () => {
  it("moves on after any failure of the model", () => {
    for (const error of [
      Object.assign(new Error("Too Many Requests"), { status: 429 }),
      Object.assign(new Error("Invalid argument"), { status: 400 }),
      new Error("No endpoints found for openai/gpt-x"),
      new Error("an answer nobody expected"),
      new EmptyReplyError("x"),
    ])
      expect(canAskAnother(error)).toBe(true);
  });

  it("does not move on after a stop or our own refusal", () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    expect(canAskAnother(abort)).toBe(false);
    expect(canAskAnother(new ForbiddenException("Not enough credits"))).toBe(
      false,
    );
    expect(canAskAnother(undefined)).toBe(false);
  });

  it("asks every free model in turn, smartest first", () => {
    const tried = new Set(["openai/gpt-5.1"]);
    const order: string[] = [];
    let next = nextReserve("openai/gpt-5.1", tried);
    while (next) {
      order.push(next);
      tried.add(next);
      next = nextReserve(next, tried);
    }
    expect(order).toEqual(QUALITY);
  });

  it("leaves a file only to models that can open it", () => {
    const tried = new Set(["google/gemini-3.8-flash"]);
    expect(
      nextReserve("google/gemini-3.8-flash", tried, { needsFiles: true }),
    ).toBe("google/gemini-3.6-flash");
  });

  it("finds a reply after failures and useless answers", async () => {
    const ask = jest
      .fn()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValueOnce("")
      .mockResolvedValueOnce("done");
    const onFailure = jest.fn();
    await expect(
      firstReply({
        preferred: ["a", undefined],
        total: 1000,
        each: 500,
        ask,
        onFailure,
      }),
    ).resolves.toEqual({ model: QUALITY[1], reply: "done" });
    expect(onFailure.mock.calls).toEqual([
      ["a", "busy"],
      [QUALITY[0], "no usable answer"],
    ]);
  });

  it("stops asking when the time is over", async () => {
    const ask = jest.fn(
      (_model: string, signal: AbortSignal) =>
        new Promise<string>((_, reject) =>
          signal.addEventListener("abort", () => reject(new Error("silent"))),
        ),
    );
    await expect(
      firstReply({ total: 60, each: 25, ask, onFailure: jest.fn() }),
    ).resolves.toBeNull();
    expect(ask.mock.calls.length).toBeGreaterThan(1);
    expect(ask.mock.calls.length).toBeLessThan(QUALITY.length);
  });

  it("hands a failed turn to the next smartest free model", () => {
    expect(
      nextReserve(
        "anthropic/claude-opus-4.6",
        new Set(["anthropic/claude-opus-4.6"]),
      ),
    ).toBe("google/gemini-3.8-flash");
    expect(
      nextReserve(
        "google/gemini-3.8-flash",
        new Set(["google/gemini-3.8-flash"]),
      ),
    ).toBe("groq/openai/gpt-oss-120b");
    expect(
      nextReserve(
        "groq/openai/gpt-oss-120b",
        new Set(["google/gemini-3.8-flash", "groq/openai/gpt-oss-120b"]),
      ),
    ).toBe("google/gemini-3.6-flash");
  });

  it("keeps pictures with models that see them", () => {
    const tried = new Set([
      "google/gemini-3.8-flash",
      "google/gemini-3.6-flash",
    ]);
    expect(
      nextReserve("google/gemini-3.6-flash", tried, { needsVision: true }),
    ).toBe("google/gemini-3-flash-preview");
    expect(
      nextReserve("cf/black-forest-labs/flux-2-dev", new Set(["x"])),
    ).toBeNull();
  });

  it("says who answered and offers the original model again", () => {
    const route = reserveRoute(
      "anthropic/claude-opus-4.6",
      "google/gemini-3.8-flash",
      0,
      150,
    );
    expect(route.model).toBe("google/gemini-3.8-flash");
    expect(route.cost).toBe(0);
    expect(route.reason).toMatch(/Claude Opus 4.6 is not responding/);
    expect(route.alternatives[0]).toEqual({
      model: "anthropic/claude-opus-4.6",
      label: "Claude Opus 4.6",
      cost: 150,
    });
  });
});
