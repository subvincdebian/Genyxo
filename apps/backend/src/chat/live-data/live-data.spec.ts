import { LiveDataService } from "./live-data.service";
import { describeLiveDataFences, runLiveDataTool } from "./live-data-tools";

function data(responses: Record<string, unknown>) {
  const service = new LiveDataService();
  const getJson = jest
    .spyOn(service as any, "getJson")
    .mockImplementation(async (url: unknown) => {
      const match = Object.keys(responses).find((part) =>
        String(url).includes(part),
      );
      if (!match)
        throw new Error(`Data service answered 404 for ${String(url)}`);
      return responses[match];
    });
  return { service, getJson };
}

describe("live data", () => {
  it("converts currencies at the ECB rate with a 30-day change", async () => {
    const { service } = data({
      "/v1/latest?base=USD&symbols=EUR": {
        date: "2026-12-04",
        rates: { EUR: 0.92584 },
      },
      "..?base=USD&symbols=EUR": {
        rates: { "2026-11-05": { EUR: 0.88 }, "2026-12-04": { EUR: 0.92584 } },
      },
    });
    const market = await service.market("usd", "eur", 250);
    expect(market).toMatchObject({
      kind: "fx",
      base: "USD",
      baseName: "US Dollar",
      quote: "EUR",
      rate: 0.92584,
      result: 231.46,
      asOf: "2026-12-04",
      changePeriod: "30d",
    });
    expect(market.change).toBeCloseTo(5.209, 2);
    expect(market.source).toMatch(/European Central Bank/);
    expect(market.series).toHaveLength(2);
  });

  it("falls back to daily rates for currencies the ECB does not publish", async () => {
    const { service } = data({
      "/v1/latest?base=USD&symbols=UAH": { date: "2026-12-04", rates: {} },
      "open.er-api.com/v6/latest/USD": {
        result: "success",
        time_last_update_unix: 1796515351,
        rates: { UAH: 45.16 },
      },
    });
    const market = await service.market("USD", "UAH");
    expect(market).toMatchObject({
      rate: 45.16,
      source: "ExchangeRate-API",
      change: null,
      series: [],
    });
  });

  it("finds a coin by its exact ticker, not the first search hit", async () => {
    const { service, getJson } = data({
      "/search?query=eth": {
        coins: [
          { id: "tether", name: "Tether", symbol: "USDT", market_cap_rank: 2 },
          {
            id: "ethereum-wormhole",
            name: "Ethereum (Wormhole)",
            symbol: "ETH",
            market_cap_rank: 900,
          },
          {
            id: "ethereum",
            name: "Ethereum",
            symbol: "ETH",
            market_cap_rank: 1,
          },
        ],
      },
      "simple/price?ids=ethereum&vs_currencies=eur": {
        ethereum: {
          eur: 1299.14,
          eur_24h_change: 1.19,
          last_updated_at: 1796551049,
        },
      },
      "coins/ethereum/market_chart": {
        prices: [
          [1796000000000, 1250],
          [1796551049000, 1299.14],
        ],
      },
    });
    const market = await service.market("eth", "EUR", 2);
    expect(market).toMatchObject({
      kind: "crypto",
      base: "ETH",
      baseName: "Ethereum",
      quote: "EUR",
      rate: 1299.14,
      result: 2598.28,
      change: 1.19,
      changePeriod: "24h",
    });
    expect(
      getJson.mock.calls.some(([url]) => String(url).includes("ids=ethereum&")),
    ).toBe(true);
  });

  it("prices a currency in a coin as the coin's inverse", async () => {
    const { service } = data({
      "/search?query=BTC": {
        coins: [
          { id: "bitcoin", name: "Bitcoin", symbol: "BTC", market_cap_rank: 1 },
        ],
      },
      "simple/price?ids=bitcoin&vs_currencies=usd": {
        bitcoin: { usd: 50000, usd_24h_change: 2, last_updated_at: 1796551049 },
      },
      "coins/bitcoin/market_chart": { prices: [] },
    });
    const market = await service.market("USD", "BTC", 1000);
    expect(market).toMatchObject({
      base: "USD",
      quote: "BTC",
      rate: 0.00002,
      result: 0.02,
      change: -2,
    });
  });

  it("shows the time in places with their offsets and the difference from the user", async () => {
    const maps = {
      geocode: jest.fn(async (place: string) =>
        place === "Tokyo"
          ? { name: "Tokyo", country: "Japan", timezone: "Asia/Tokyo" }
          : null,
      ),
    };
    const result = await runLiveDataTool(
      { data: new LiveDataService(), maps: maps as never },
      "genyxo_world_time",
      { places: ["Tokyo", "Atlantis"] },
      { timezone: "UTC" },
    );
    const card = JSON.parse(
      /```genyxo-time\n(.*)\n```/.exec(result.markdown!)![1],
    );
    expect(card.places).toEqual([
      { name: "Tokyo", country: "Japan", timezone: "Asia/Tokyo" },
    ]);
    expect(card.userTimezone).toBe("UTC");
    expect(result.output).toMatchObject({
      places: [
        {
          place: "Tokyo, Japan",
          timeZone: "Asia/Tokyo (UTC+09:00)",
          hoursFromUser: 9,
        },
      ],
      notFound: ["Atlantis"],
    });
  });

  it("explains instead of guessing when nothing is found", async () => {
    const { service } = data({ "/search?query=nocoin": { coins: [] } });
    const result = await runLiveDataTool(
      { data: service, maps: {} as never },
      "genyxo_market",
      { from: "nocoin" },
      {},
    );
    expect(result.markdown).toBeUndefined();
    expect((result.output as { error: string }).error).toMatch(
      /No coin called nocoin/,
    );
  });

  it("leaves later turns a one-line summary of each card", () => {
    const market = {
      asOf: "2026-12-04",
      amount: 250,
      base: "USD",
      result: 231.46,
      quote: "EUR",
      source: "ECB",
      series: [{ at: "x", value: 1 }],
    };
    const time = {
      at: "2026-12-06T10:00:00Z",
      places: [{ name: "Tokyo", timezone: "Asia/Tokyo" }],
    };
    const fence = (kind: string, data: unknown) =>
      "```genyxo-" + kind + "\n" + JSON.stringify(data) + "\n```";
    expect(
      describeLiveDataFences(
        `A ${fence("market", market)} B ${fence("time", time)}`,
      ),
    ).toBe(
      "A [Rate 2026-12-04: 250 USD = 231.46 EUR (ECB)] B [World clock at 2026-12-06T10:00:00Z: Tokyo (Asia/Tokyo)]",
    );
  });
});
