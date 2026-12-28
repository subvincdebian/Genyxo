import { readPeriod } from "./days";
import type { MetricRow } from "./daily-metrics.service";
import { ProductMetrics } from "./product-metrics.service";

const NOW = new Date("2026-12-28T12:00:00.000Z");
const line = (
  day: string,
  key: string,
  value: number,
  dimension = "",
): MetricRow => ({ day, key, value, dimension });

function setup({
  rows,
  distinct,
  ai = [],
  cohorts = [[], []],
}: {
  rows: MetricRow[];
  distinct: { active: number; buyers: number };
  ai?: Record<string, unknown>[];
  cohorts?: [Record<string, unknown>[], Record<string, unknown>[]];
}) {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes("ai_usage_daily") && sql.includes("SUM(")) return ai;
    if (sql.includes("COUNT(DISTINCT u.")) return cohorts[1];
    if (sql.includes('AS "size"') || sql.includes("AS `size`"))
      return cohorts[0];
    if (sql.includes("MIN(")) return [{ day: "2026-01-01" }];
    if (sql.includes("SUM(`credits`)")) return [{ total: "1234.5" }];
    if (sql.includes("support_tickets")) return [{ total: 3 }];
    return [];
  });
  const cache = new Map<string, unknown>();
  return new ProductMetrics(
    { options: { type: "mysql" }, manager: { query } } as never,
    {
      firstDay: async () => "2026-01-01",
      range: async (from: string, to: string) =>
        rows.filter((row) => row.day >= from && row.day <= to),
      distinct: async (_from: string, to: string) =>
        to === "2026-12-28" ? distinct : { active: 0, buyers: 0 },
    } as never,
    {
      limits: async () => ({ serviceUsd: 0, accountUsd: 0 }),
      spentToday: async () => 0,
    } as never,
    { listModels: () => [] } as never,
    {
      get: async (key: string) => cache.get(key) ?? null,
      set: async (key: string, value: unknown) => void cache.set(key, value),
    } as never,
  );
}

describe("ProductMetrics", () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  it("computes the overview from fixed days", async () => {
    const metrics = setup({
      rows: [
        line("2026-12-27", "dau", 20),
        line("2026-12-28", "dau", 40),
        line("2026-12-28", "wau", 70),
        line("2026-12-28", "mau", 120),
        line("2026-12-27", "new_users", 8),
        line("2026-12-28", "new_users", 2),
        line("2026-12-28", "activated", 5),
        line("2026-12-28", "orders", 4),
        line("2026-12-28", "orders", 4, "ignored"),
        line("2026-12-28", "revenue", 100),
        line("2026-12-28", "refunds", 20),
        line("2026-12-28", "repeat_orders", 1),
        line("2026-12-26", "new_users", 5),
      ],
      distinct: { active: 50, buyers: 4 },
      ai: [{ day: "2026-12-28", cost: 8_000_000 }],
    });
    const { totals, series, days } = await metrics.overview(
      readPeriod({ days: 2 }),
    );
    const value = (key: string) => totals[key].value;
    expect(days).toEqual(["2026-12-27", "2026-12-28"]);
    expect(value("dau")).toBe(30);
    expect(value("wau")).toBe(70);
    expect(value("mau")).toBe(120);
    expect(value("stickiness")).toBe(0.25);
    expect(value("newUsers")).toBe(10);
    expect(totals.newUsers.previous).toBe(5);
    expect(value("activation")).toBe(0.5);
    expect(value("net")).toBe(80);
    expect(value("averageOrder")).toBe(25);
    expect(value("conversion")).toBe(0.08);
    expect(value("arpu")).toBe(1.6);
    expect(value("arppu")).toBe(20);
    expect(value("repeatShare")).toBe(0.25);
    expect(value("aiCost")).toBe(8);
    expect(value("margin")).toBeCloseTo(0.9);
    expect(value("creditsLeft")).toBe(1234.5);
    expect(series.net).toEqual([0, 80]);
  });

  it("does not invent a margin when nothing was measured", async () => {
    const metrics = setup({
      rows: [line("2026-12-28", "revenue", 100)],
      distinct: { active: 0, buyers: 0 },
    });
    const { totals } = await metrics.overview(readPeriod({ days: 7 }));
    expect(totals.aiCost.value).toBeNull();
    expect(totals.margin.value).toBeNull();
    expect(totals.conversion.value).toBeNull();
    expect(totals.stickiness.value).toBeNull();
  });

  it("hides groups of fewer than five people from the investor board", async () => {
    const rows = [
      line("2026-12-28", "dau", 30),
      line("2026-12-28", "wau", 4),
      line("2026-12-28", "mau", 60),
      line("2026-12-28", "new_users", 3),
      line("2026-12-28", "activated", 2),
      line("2026-12-28", "orders", 3),
      line("2026-12-28", "revenue", 90),
    ];
    const cohorts: [Record<string, unknown>[], Record<string, unknown>[]] = [
      [
        { week: "2026-12-21", size: 20 },
        { week: "2026-12-28", size: 4 },
      ],
      [
        { week: "2026-12-21", active: "2026-12-21", people: 20 },
        { week: "2026-12-21", active: "2026-12-28", people: 4 },
        { week: "2026-12-28", active: "2026-12-28", people: 4 },
      ],
    ];
    const board = await setup({
      rows,
      cohorts,
      distinct: { active: 50, buyers: 3 },
    }).board(readPeriod({ days: 28 }));
    expect(board.totals.mau.value).toBe(60);
    expect(board.totals.wau.value).toBeNull();
    expect(board.totals.newUsers.value).toBeNull();
    expect(board.totals.activation.value).toBeNull();
    expect(board.totals.payingUsers.value).toBeNull();
    expect(board.totals.net.value).toBeNull();
    expect(board.totals.conversion.value).toBeNull();
    expect(board.series.net).toBeNull();
    const last = board.cohorts.slice(-2);
    expect(last[0]).toMatchObject({ size: 20, weeks: [1, null] });
    expect(last[1]).toMatchObject({ size: null, weeks: [null] });
  });

  it("gives an investor no names, emails, ids or lists", async () => {
    const board = await setup({
      rows: [
        line("2026-12-28", "mau", 60),
        line("2026-12-28", "answers", 9, "secret-model@example.test"),
        line("2026-12-28", "revenue_provider", 9, "PROVIDER"),
      ],
      distinct: { active: 50, buyers: 8 },
    }).board(readPeriod({ days: 28 }));
    const text = JSON.stringify(board);
    expect(text).not.toMatch(
      /@|email|userId|"name"|provider|ticket|creditsLeft|"id"/i,
    );
    expect(Object.keys(board).sort()).toEqual([
      "cohorts",
      "days",
      "period",
      "series",
      "since",
      "totals",
      "updatedAt",
    ]);
  });
});

describe("readPeriod", () => {
  const now = NOW.getTime();
  it("compares with the days just before", () => {
    expect(readPeriod({ days: 7 }, now)).toEqual({
      from: "2026-12-22",
      to: "2026-12-28",
      days: 7,
      previousFrom: "2026-12-15",
      previousTo: "2026-12-21",
    });
  });
  it("refuses broken and endless periods", () => {
    expect(() =>
      readPeriod({ from: "2026-02-31", to: "2026-03-01" }, now),
    ).toThrow();
    expect(() =>
      readPeriod({ from: "2026-12-20", to: "2026-12-10" }, now),
    ).toThrow();
    expect(() => readPeriod({ from: "2020-01-01" }, now)).toThrow("400");
  });
});
