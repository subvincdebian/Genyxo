import { parseFunnelHits } from "./funnel-events";
import { AnalyticsService } from "./analytics.service";
import type { FunnelDaily } from "./funnel-daily.entity";
import type { Repository } from "typeorm";

describe("funnel analytics", () => {
  it("keeps only known events and allowed labels", () => {
    expect(
      parseFunnelHits({
        events: [
          { event: "landing_view" },
          { event: "story_chapter", label: "voice" },
          { event: "story_chapter", label: "<script>" },
          { event: "cta_click", label: "hero_chat" },
          { event: "landing_view", label: "someone@example.com" },
          { event: "drop_table" },
          "nope",
        ],
      }),
    ).toEqual([
      { event: "landing_view", label: "" },
      { event: "story_chapter", label: "voice" },
      { event: "cta_click", label: "hero_chat" },
    ]);
    expect(parseFunnelHits(null)).toEqual([]);
    expect(
      parseFunnelHits({ events: Array(40).fill({ event: "landing_view" }) }),
    ).toHaveLength(25);
  });

  it("adds repeated hits as one increment per counter", async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const service = new AnalyticsService({
      query,
    } as unknown as Repository<FunnelDaily>);
    await service.record([
      { event: "landing_view", label: "" },
      { event: "landing_view", label: "" },
      { event: "cta_click", label: "hero_chat" },
    ]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual([
      expect.any(String),
      "landing_view",
      "",
      2,
      expect.any(String),
      "cta_click",
      "hero_chat",
      1,
    ]);
  });

  it("never throws when the database is unavailable", async () => {
    const service = new AnalyticsService({
      query: jest.fn().mockRejectedValue(new Error("down")),
    } as unknown as Repository<FunnelDaily>);
    await expect(service.track("chat_view")).resolves.toBeUndefined();
  });

  it("reports the funnel with conversion between steps", async () => {
    const day = new Date().toISOString().slice(0, 10);
    const find = jest.fn().mockResolvedValue([
      { day, event: "landing_view", label: "", count: 200 },
      { day, event: "story_chapter", label: "model", count: 120 },
      { day, event: "story_chapter", label: "composer", count: 60 },
      { day, event: "cta_click", label: "hero_chat", count: 20 },
      { day, event: "cta_click", label: "compare_chat", count: 10 },
      { day, event: "signup_completed", label: "email", count: 6 },
    ]);
    const service = new AnalyticsService({
      find,
    } as unknown as Repository<FunnelDaily>);
    const report = await service.funnel(7);
    const step = (event: string, label: string | null = null) =>
      report.steps.find((s) => s.event === event && s.label === label)!;
    expect(step("landing_view").count).toBe(200);
    expect(step("story_chapter", "model").fromStart).toBeCloseTo(0.6);
    expect(step("story_chapter", "composer").fromPrevious).toBeCloseTo(0.5);
    expect(step("cta_click").count).toBe(30);
    expect(step("signup_completed").count).toBe(6);
    expect(report.totals.cta_click).toEqual({
      hero_chat: 20,
      compare_chat: 10,
    });
  });
});

it("does not take the server's own steps from a visitor", () => {
  expect(
    parseFunnelHits({
      events: [
        { event: "signup_completed", label: "email" },
        { event: "email_verified" },
        { event: "chat_view" },
      ],
    }),
  ).toEqual([{ event: "chat_view", label: "" }]);
});
