import axios from "axios";
import { ModelType, PricingService } from "../chat/pricing.service";
import { comparePrices, creditsNeeded, readCatalogue } from "./price-watch";
import { PriceWatch } from "./price-watch.service";

const NOW = Date.UTC(2027, 0, 1);
const DAY = 86_400_000;
const listed = (
  id: string,
  input: number,
  output: number,
  extra: object = {},
) => ({
  id,
  input,
  output,
  created: NOW - 60 * DAY,
  score: null,
  expires: null,
  ...extra,
});
const ours = (id: string, cost: number, input = 0, output = 0) => ({
  id,
  cost,
  type: ModelType.TEXT,
  ...(cost ? { usd: { input, output } } : {}),
});

describe("comparePrices", () => {
  it("is quiet while nothing changed", () => {
    expect(
      comparePrices(
        [listed("a/opus-5.6", 4, 20), listed("b/tiny:free", 0, 0)],
        [ours("a/opus-5.6", 75, 4, 20), ours("b/tiny:free", 0)],
        NOW,
      ),
    ).toEqual([]);
  });

  it("finds dearer, cheaper, gone and leaving models", () => {
    const found = comparePrices(
      [
        listed("a/opus-5.6", 5, 25),
        listed("a/fable-5.2", 2, 10),
        listed("b/tiny:free", 0.1, 0.2),
        listed("c/flash", 0.1, 0.5, { expires: "2027-01-28" }),
        listed("c/pro", 0.1, 0.5, { expires: "2027-12-28" }),
      ],
      [
        ours("a/opus-5.6", 75, 4, 20),
        ours("a/fable-5.2", 150, 8, 40),
        ours("b/tiny:free", 0),
        ours("c/flash", 5, 0.1, 0.5),
        ours("c/pro", 5, 0.1, 0.5),
        ours("d/old", 20, 1, 5),
      ],
      NOW,
    );
    expect(found.map(({ kind, model }) => [kind, model])).toEqual([
      ["gone", "d/old"],
      ["dearer", "a/opus-5.6"],
      ["dearer", "b/tiny:free"],
      ["leaving", "c/flash"],
      ["cheaper", "a/fable-5.2"],
    ]);
    expect(found[1]).toMatchObject({ credits: 75, advised: 95 });
    expect(found[4]).toMatchObject({ credits: 150, advised: 40 });
  });

  it("notices a newer version and a strong new line, not old or batch ones", () => {
    const recent = { created: NOW - DAY };
    const found = comparePrices(
      [
        listed("a/opus-5.6", 4, 20),
        listed("a/opus-5.7", 4, 20, { ...recent, score: 70 }),
        listed("a/opus-5.7:batch", 2, 10, recent),
        listed("a/opus-5.5", 4, 20, { created: NOW - 90 * DAY }),
        listed("a/sonata-1", 1, 5, { ...recent, score: 55 }),
        listed("a/weak-1", 1, 5, { ...recent, score: 12 }),
        listed("z/unknown-1", 1, 5, { ...recent, score: 80 }),
        listed("d/deepseek-v4.1-flash-1214", 0.1, 0.6),
        listed("d/deepseek-v4.2-flash", 0.1, 0.6, recent),
      ],
      [
        ours("a/opus-5.6", 75, 4, 20),
        ours("d/deepseek-v4.1-flash-1214", 5, 0.1, 0.6),
      ],
      NOW,
    );
    expect(found).toEqual([
      expect.objectContaining({
        kind: "newer",
        model: "a/opus-5.7",
        replaces: "a/opus-5.6",
        score: 70,
      }),
      expect.objectContaining({
        kind: "newer",
        model: "d/deepseek-v4.2-flash",
      }),
      expect.objectContaining({ kind: "fresh", model: "a/sonata-1" }),
    ]);
  });

  it("asks for the credits our prices already use", () => {
    const pricing = new PricingService();
    for (const { id, cost } of pricing.listModels()) {
      const usd = pricing.getModelConfig(id)?.usd;
      if (usd) expect([id, creditsNeeded(usd) <= cost]).toEqual([id, true]);
    }
  });

  it("reads the catalogue and skips broken rows", () => {
    expect(
      readCatalogue({
        data: [
          {
            id: "a/one",
            created: 1,
            pricing: { prompt: "0.000004", completion: "0.00002" },
            benchmarks: { artificial_analysis: { intelligence_index: 65 } },
          },
          { id: "a/router", pricing: { prompt: "-1", completion: "-1" } },
          { id: "a/none" },
          null,
        ],
      }),
    ).toEqual([
      {
        id: "a/one",
        created: 1_000,
        input: 4,
        output: 20,
        score: 65,
        expires: null,
      },
    ]);
    expect(readCatalogue("oops")).toEqual([]);
  });
});

describe("PriceWatch", () => {
  afterEach(() => jest.restoreAllMocks());
  const setup = () => {
    let saved: any = null;
    const settings = {
      save: jest.fn(async (row: unknown) => (saved = row)),
      findOne: async () => saved,
    };
    const alerts = { alert: jest.fn(async () => undefined) };
    const pricing = new PricingService();
    const watch = new PriceWatch(settings as any, pricing, alerts as any);
    const answer = (change: (row: any) => any) =>
      jest.spyOn(axios, "get").mockResolvedValue({
        data: {
          data: [
            ...pricing.listModels().flatMap(({ id }) => {
              const usd = pricing.getModelConfig(id)?.usd;
              return change({
                id,
                created: 1,
                pricing: {
                  prompt: String((usd?.input ?? 0) / 1e6),
                  completion: String((usd?.output ?? 0) / 1e6),
                },
              });
            }),
            ...Array.from({ length: 100 }, (_, index) => ({
              id: `other/model-${index}`,
              created: 1,
              pricing: { prompt: "0.000001", completion: "0.000001" },
            })),
          ],
        },
      });
    return { watch, settings, alerts, answer };
  };

  it("keeps the report and warns once about the same change", async () => {
    const { watch, alerts, answer } = setup();
    answer((row) => row);
    expect(await watch.check()).toBe(0);
    expect(alerts.alert).not.toHaveBeenCalled();
    answer((row) => (row.id === "x-ai/grok-4.7" ? [] : row));
    expect(await watch.check()).toBe(1);
    expect(await watch.check()).toBe(1);
    expect(await watch.urgent()).toBe(1);
    expect(alerts.alert).toHaveBeenCalledTimes(1);
    expect((await watch.last())?.findings).toEqual([
      { kind: "gone", model: "x-ai/grok-4.7", credits: 30 },
    ]);
  });

  it("asks OpenRouter once a month, though maintenance runs weekly", async () => {
    const { watch, answer } = setup();
    const get = answer((row) => row);
    jest.useFakeTimers({ now: NOW });
    try {
      for (let week = 0; week < 9; week++) {
        jest.setSystemTime(NOW + week * 7 * DAY);
        await watch.monthly();
      }
    } finally {
      jest.useRealTimers();
    }
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("does not call every model gone when the catalogue is empty", async () => {
    const { watch, settings } = setup();
    jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [] } });
    await expect(watch.check()).rejects.toThrow("not complete");
    expect(settings.save).not.toHaveBeenCalled();
  });
});
