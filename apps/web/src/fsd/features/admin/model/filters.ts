"use client";
import { useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";

export function useFilters<Key extends string>(keys: readonly Key[]) {
  const search = useSearchParams();
  const values = useMemo(
    () =>
      Object.fromEntries(
        keys.map((key) => [key, search.get(key) ?? ""]),
      ) as Record<Key, string>,
    [keys, search],
  );
  const change = useCallback((next: Partial<Record<Key | "page", string>>) => {
    const params = new URLSearchParams(window.location.search);
    if (!("page" in next)) params.delete("page");
    for (const [key, value] of Object.entries(next))
      if (typeof value === "string" && value) params.set(key, value);
      else params.delete(key);
    const text = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${text ? `?${text}` : ""}`,
    );
  }, []);
  const page = Math.max(1, Number(search.get("page")) || 1);
  return { values, page, change };
}

export const PERIODS = ["7", "28", "90", "365"] as const;
const PERIOD_KEYS = ["days", "from", "to"] as const;

export function usePeriod() {
  const { values, change } = useFilters(PERIOD_KEYS);
  const custom = Boolean(values.from && values.to);
  const days = (PERIODS as readonly string[]).includes(values.days)
    ? values.days
    : "28";
  const query: Record<string, string> = custom
    ? { from: values.from, to: values.to }
    : { days };
  return { custom, days, from: values.from, to: values.to, query, change };
}
