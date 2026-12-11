import { Injectable } from "@nestjs/common";

/**
 * Exact, sourced numbers for things a model must not guess: exchange rates
 * and crypto prices. Every answer names its source and when it was measured.
 *
 * - Currencies: ECB reference rates (Frankfurter), updated on ECB working
 *   days around 16:00 CET, with a 30-day history; currencies the ECB does
 *   not publish fall back to ExchangeRate-API's daily rates.
 * - Crypto: CoinGecko's aggregated spot price, 24-hour change and 7 days.
 */
const HOSTS = new Set([
  "api.frankfurter.dev",
  "open.er-api.com",
  "api.coingecko.com",
]);
const USER_AGENT = "Genyxo/1.0 (+https://genyxo.com)";

export type PricePoint = { at: string; value: number };
type FxSeries = { rates: Record<string, Record<string, number>> };

export type Market = {
  kind: "fx" | "crypto";
  /** What is priced, e.g. "USD" or "BTC". */
  base: string;
  baseName: string;
  /** What it is priced in, e.g. "EUR". */
  quote: string;
  amount: number;
  /** Price of one base unit in the quote currency. */
  rate: number;
  /** amount × rate. */
  result: number;
  /** Change over the series (fx: 30 days) or 24 hours (crypto), in %. */
  change: number | null;
  changePeriod: "24h" | "30d" | null;
  /** When the price was measured: ISO date (fx) or date-time (crypto). */
  asOf: string;
  source: string;
  sourceUrl: string;
  icon?: string;
  series: PricePoint[];
};

const FIAT = new Set(Intl.supportedValuesOf("currency"));
const round = (value: number, digits: number) =>
  Number(value.toPrecision(digits));

@Injectable()
export class LiveDataService {
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  private async cached<T>(
    key: string,
    ttl: number,
    load: () => Promise<T>,
  ): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value as T;
    const value = await load();
    if (this.cache.size > 300)
      this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  private async getJson<T>(url: string): Promise<T> {
    const target = new URL(url);
    if (target.protocol !== "https:" || !HOSTS.has(target.hostname))
      throw new Error("Data host is not allowed");
    const response = await fetch(target, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok)
      throw new Error(`Data service answered ${response.status}`);
    return (await response.json()) as T;
  }

  static isFiat(code: string) {
    return FIAT.has(code.toUpperCase());
  }

  /** `amount` of `from` in `to`: currencies, crypto, or crypto priced in a currency. */
  async market(from: string, to: string, amount = 1): Promise<Market> {
    // Codes are compared upper-case; coin names are searched as written.
    const base = from.trim().toUpperCase();
    const quote = (to || "USD").trim().toUpperCase();
    if (!base) throw new Error("Say which currency or coin to price");
    if (LiveDataService.isFiat(base) && LiveDataService.isFiat(quote))
      return this.fx(base, quote, amount);
    if (!LiveDataService.isFiat(base))
      return this.crypto(
        from.trim(),
        LiveDataService.isFiat(quote) ? quote : "USD",
        amount,
      );
    // A currency priced in a coin: the inverse of the coin's price.
    const coin = await this.crypto((to || "").trim(), base, 1);
    const rate = 1 / coin.rate;
    return {
      ...coin,
      base,
      baseName: base,
      quote: coin.base,
      amount,
      rate: round(rate, 6),
      result: round(amount * rate, 6),
      change: coin.change === null ? null : round(-coin.change, 3),
      series: coin.series.map((point) => ({
        at: point.at,
        value: round(1 / point.value, 6),
      })),
    };
  }

  private async fx(
    base: string,
    quote: string,
    amount: number,
  ): Promise<Market> {
    const names = new Intl.DisplayNames(["en"], { type: "currency" });
    try {
      const latest = await this.cached(`fx:${base}:${quote}`, 30 * 60_000, () =>
        this.getJson<{ date: string; rates: Record<string, number> }>(
          `https://api.frankfurter.dev/v1/latest?base=${base}&symbols=${quote}`,
        ),
      );
      const rate = latest.rates?.[quote];
      if (!Number.isFinite(rate)) throw new Error("not published by the ECB");
      const start = new Date(Date.parse(latest.date) - 30 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const history = await this.cached(
        `fx-series:${base}:${quote}:${start}`,
        6 * 3600_000,
        () =>
          this.getJson<FxSeries>(
            `https://api.frankfurter.dev/v1/${start}..?base=${base}&symbols=${quote}`,
          ),
      ).catch((): FxSeries => ({ rates: {} }));
      const series = Object.entries(history.rates || {})
        .map(([at, rates]) => ({ at, value: rates[quote] }))
        .filter((point) => Number.isFinite(point.value));
      const first = series[0]?.value;
      return {
        kind: "fx",
        base,
        baseName: names.of(base) || base,
        quote,
        amount,
        rate,
        result: round(amount * rate, 8),
        change: first ? round(((rate - first) / first) * 100, 3) : null,
        changePeriod: first ? "30d" : null,
        asOf: latest.date,
        source: "European Central Bank (via Frankfurter)",
        sourceUrl:
          "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html",
        series,
      };
    } catch {
      // Currencies outside the ECB's list (UAH, KZT…): daily rates, no history.
      const daily = await this.cached(`er:${base}`, 60 * 60_000, () =>
        this.getJson<{
          result: string;
          time_last_update_unix: number;
          rates: Record<string, number>;
        }>(`https://open.er-api.com/v6/latest/${base}`),
      );
      const rate = daily.rates?.[quote];
      if (daily.result !== "success" || !Number.isFinite(rate))
        throw new Error(`No exchange rate for ${base} to ${quote}`);
      return {
        kind: "fx",
        base,
        baseName: names.of(base) || base,
        quote,
        amount,
        rate,
        result: round(amount * rate, 8),
        change: null,
        changePeriod: null,
        asOf: new Date(daily.time_last_update_unix * 1000)
          .toISOString()
          .slice(0, 10),
        source: "ExchangeRate-API",
        sourceUrl: "https://www.exchangerate-api.com",
        series: [],
      };
    }
  }

  /** A coin by ticker or name: the exact ticker wins, the largest coin breaks ties. */
  private async coin(query: string) {
    const found = await this.cached(
      `coin:${query.toLowerCase()}`,
      24 * 3600_000,
      () =>
        this.getJson<{
          coins?: {
            id: string;
            name: string;
            symbol: string;
            market_cap_rank: number | null;
            large?: string;
          }[];
        }>(
          `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(query)}`,
        ),
    );
    const coins = found.coins || [];
    const rank = (coin: { market_cap_rank: number | null }) =>
      coin.market_cap_rank ?? Number.MAX_SAFE_INTEGER;
    const pick = (list: typeof coins) =>
      list.sort((a, b) => rank(a) - rank(b))[0];
    return (
      pick(
        coins.filter(
          (coin) => coin.symbol.toUpperCase() === query.toUpperCase(),
        ),
      ) ||
      pick(
        coins.filter((coin) => coin.name.toLowerCase() === query.toLowerCase()),
      ) ||
      coins[0] ||
      null
    );
  }

  private async crypto(
    query: string,
    quote: string,
    amount: number,
  ): Promise<Market> {
    const coin = await this.coin(query);
    if (!coin) throw new Error(`No coin called ${query}`);
    const vs = quote.toLowerCase();
    const price = await this.cached(`cg:${coin.id}:${vs}`, 60_000, () =>
      this.getJson<Record<string, Record<string, number>>>(
        `https://api.coingecko.com/api/v3/simple/price?ids=${coin.id}&vs_currencies=${vs}&include_24hr_change=true&include_last_updated_at=true`,
      ),
    );
    const row = price[coin.id];
    const rate = row?.[vs];
    if (!Number.isFinite(rate))
      throw new Error(`No ${quote} price for ${coin.name}`);
    const chart = await this.cached(
      `cg-chart:${coin.id}:${vs}`,
      10 * 60_000,
      () =>
        this.getJson<{ prices: [number, number][] }>(
          `https://api.coingecko.com/api/v3/coins/${coin.id}/market_chart?vs_currency=${vs}&days=7`,
        ),
    ).catch(() => ({ prices: [] as [number, number][] }));
    const points = chart.prices || [];
    const step = Math.max(1, Math.ceil(points.length / 56));
    return {
      kind: "crypto",
      base: coin.symbol.toUpperCase(),
      baseName: coin.name,
      quote,
      amount,
      rate,
      result: round(amount * rate, 10),
      change: Number.isFinite(row[`${vs}_24h_change`])
        ? round(row[`${vs}_24h_change`], 3)
        : null,
      changePeriod: "24h",
      asOf: new Date(
        (row.last_updated_at || Date.now() / 1000) * 1000,
      ).toISOString(),
      source: "CoinGecko",
      sourceUrl: `https://www.coingecko.com/en/coins/${coin.id}`,
      icon: coin.large,
      series: points
        .filter((_, index) => index % step === 0 || index === points.length - 1)
        .map(([at, value]) => ({ at: new Date(at).toISOString(), value })),
    };
  }
}
