import type { UsageReport } from "../account-records";
import { api } from "../api";
import { readFailure } from "../contracts";
import { dayKey, dayOf } from "../time-log";

const DAY = 86_400_000;
export type UsageView = UsageReport & Readonly<{ full: boolean }>;

export async function loadUsage(
  from: string,
  to: string,
  model: string,
): Promise<UsageView> {
  try {
    return {
      ...(await api.usageReport(from, to, model || undefined)),
      full: true,
    };
  } catch (error) {
    if (readFailure(error).code !== "outdated") throw error;
    const length = (dayOf(to).getTime() - dayOf(from).getTime()) / DAY + 1;
    const usage = await api.usage(length <= 7 ? 7 : length <= 30 ? 30 : 90);
    if (!usage) throw error;
    return {
      totalCredits: usage.totalCredits,
      requests: usage.requests,
      previousCredits: 0,
      previousRequests: 0,
      days: usage.days,
      models: usage.models,
      projects: [],
      full: false,
    };
  }
}

export function forecast(
  days: readonly Readonly<{ credits: number }>[],
  balance: number,
): number | null {
  const last = days.slice(-14);
  const spent = last.reduce((sum, day) => sum + day.credits, 0);
  if (last.length < 3 || spent <= 0) return null;
  return Math.floor(balance / (spent / last.length));
}
export const daysAgo = (days: number) =>
  dayKey(new Date(Date.now() - days * DAY));
