"use client";
import { useMemo } from "react";
import { useLanguage } from "@/shared/i18n";

export type Unit = "count" | "money" | "share" | "ms";

export function useFormat() {
  const { lang } = useLanguage();
  return useMemo(() => {
    const count = (value: number, compact = false) =>
      new Intl.NumberFormat(lang, {
        maximumFractionDigits: compact && value >= 10_000 ? 1 : value < 100 ? 1 : 0,
        notation: compact && value >= 10_000 ? "compact" : "standard",
      }).format(value);
    const money = (value: number, compact = false) => {
      const size = Math.abs(value);
      return new Intl.NumberFormat(lang, {
        style: "currency",
        currency: "USD",
        currencyDisplay: "narrowSymbol",
        notation: compact && size >= 10_000 ? "compact" : "standard",
        minimumFractionDigits: size >= 10_000 ? 0 : 2,
        maximumFractionDigits:
          size >= 10_000 ? (compact ? 1 : 0) : size > 0 && size < 0.1 ? 4 : 2,
      }).format(value);
    };
    const share = (value: number) =>
      new Intl.NumberFormat(lang, {
        style: "percent",
        maximumFractionDigits: Math.abs(value) < 0.1 ? 1 : 0,
      }).format(value);
    const ms = (value: number) =>
      new Intl.NumberFormat(lang, {
        style: "unit",
        unit: "second",
        maximumFractionDigits: 1,
      }).format(value / 1000);
    const day = (value: string) =>
      new Intl.DateTimeFormat(lang, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${value}T00:00:00Z`));
    const longDay = (value: string) =>
      new Intl.DateTimeFormat(lang, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
    const moment = (value: string | number) =>
      new Intl.DateTimeFormat(lang, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value));
    const time = (value: string | number) =>
      new Intl.DateTimeFormat(lang, { timeStyle: "short" }).format(
        new Date(value),
      );
    const unit = (value: number | null, kind: Unit, compact = false) =>
      value === null
        ? "–"
        : kind === "money"
          ? money(value, compact)
          : kind === "share"
            ? share(value)
            : kind === "ms"
              ? ms(value)
              : count(value, compact);
    return { count, money, share, ms, day, longDay, moment, time, unit };
  }, [lang]);
}
