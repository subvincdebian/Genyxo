"use client";
import { useId, useMemo } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./LiveDataCards.module.css";

const COIN_ICON = /^https:\/\/(?:coin-images|assets)\.coingecko\.com\/coins\/images\/[\w./-]+(?:\?\d+)?$/;

export type MarketData = {
  kind: "fx" | "crypto";
  base: string;
  baseName: string;
  quote: string;
  amount: number;
  rate: number;
  result: number;
  change: number | null;
  changePeriod: "24h" | "30d" | null;
  asOf: string;
  source: string;
  sourceUrl: string;
  icon?: string;
  series: { at: string; value: number }[];
};

/** ISO 4217 currencies only: "BTC" is three letters too, but not a currency. */
const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));
const isCurrency = (code: string) => CURRENCIES.has(code);

/** A line and a soft area under it, scaled to the series' own range. */
function Sparkline({ points, rising }: { points: number[]; rising: boolean }) {
  const id = useId();
  if (points.length < 2) return null;
  const width = 320;
  const height = 72;
  const low = Math.min(...points);
  const high = Math.max(...points);
  const span = high - low || 1;
  const coords = points.map((value, index) => [(index / (points.length - 1)) * width, height - 4 - ((value - low) / span) * (height - 8)]);
  const line = coords.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return (
    <svg className={styles.spark} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true" data-rising={rising || undefined}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".22" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${width} ${height} L0 ${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/**
 * An exchange rate or a coin's price, like Apple Stocks: the converted
 * amount, the rate, the change with its period, the recent chart, and the
 * source with the moment it was measured.
 */
export function MarketCard({ data }: { data: MarketData }) {
  const { t, lang } = useLanguage();
  /** Amounts to the cent; small values and rates by significant digits. */
  const money = useMemo(
    () =>
      (value: number, code: string, precise = false) => {
        const digits: Intl.NumberFormatOptions =
          Math.abs(value) >= 1 && !precise ? { maximumFractionDigits: 2, minimumFractionDigits: 2 } : { maximumSignificantDigits: precise ? 6 : 4 };
        return isCurrency(code)
          ? new Intl.NumberFormat(lang, { style: "currency", currency: code, ...digits }).format(value)
          : `${new Intl.NumberFormat(lang, digits).format(value)} ${code}`;
      },
    [lang],
  );
  const rising = (data.change ?? 0) >= 0;
  const period = data.changePeriod === "24h" ? t("market.day", "24 hours") : data.changePeriod === "30d" ? t("market.month", "30 days") : "";
  const asOf = data.asOf.includes("T")
    ? new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(data.asOf))
    : new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${data.asOf}T12:00:00Z`));
  const quoteName = isCurrency(data.quote) ? new Intl.DisplayNames([lang], { type: "currency" }).of(data.quote) || data.quote : data.quote;
  const baseName = isCurrency(data.base) ? new Intl.DisplayNames([lang], { type: "currency" }).of(data.base) || data.baseName : data.baseName;
  return (
    <section className={styles.card} aria-label={`${baseName} → ${quoteName}: ${money(data.rate, data.quote, true)}`}>
      <header className={styles.head}>
        <span className={styles.badge} aria-hidden="true">
          {data.icon && COIN_ICON.test(data.icon) ? <img src={data.icon} alt="" width={28} height={28} referrerPolicy="no-referrer" /> : data.base.slice(0, 3)}
        </span>
        <span className={styles.titles}>
          <strong>
            {baseName} → {quoteName}
          </strong>
          <small>
            {data.base}/{data.quote}
          </small>
        </span>
        {data.change !== null && (
          <span className={styles.change} data-rising={rising || undefined}>
            {rising ? "▲" : "▼"} {Math.abs(data.change).toFixed(2)}%<small>{period}</small>
          </span>
        )}
      </header>
      <p className={styles.value}>
        {data.amount !== 1 && <span className={styles.from}>{money(data.amount, data.base)} =</span>}
        {money(data.result, data.quote)}
      </p>
      {data.amount !== 1 && (
        <p className={styles.rate}>
          1 {data.base} = {money(data.rate, data.quote, true)}
        </p>
      )}
      <Sparkline points={data.series.map((point) => point.value)} rising={rising} />
      <footer className={styles.source}>
        <a href={data.sourceUrl} target="_blank" rel="noopener noreferrer">
          {data.source}
        </a>
        <span>
          · {t("market.as_of", "As of")} {asOf}
        </span>
      </footer>
    </section>
  );
}
