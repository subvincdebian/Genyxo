import { Injectable, Optional } from "@nestjs/common";
import { RedisCacheService } from "../../common/redis-cache.service";
import { providerOf } from "./providers";

export type FailureReason =
  | "day_limit"
  | "minute_limit"
  | "overloaded"
  | "timeout"
  | "empty"
  | "rejected"
  | "access"
  | "missing"
  | "other";

const MINUTE = 60_000;
const SYNC_MS = 5_000;
const KEY = "model_rest";
const FIELD_LIMIT = 40;

const FREE_POOL = "openrouter/*:free";

const rests = new Map<string, number>();

const isPooled = (model: string) =>
  model.endsWith(":free") || model === "openrouter/free";

export function isResting(model: string, now = Date.now()) {
  const until = Math.max(
    rests.get(model) ?? 0,
    isPooled(model) ? (rests.get(FREE_POOL) ?? 0) : 0,
  );
  return until > now;
}

export const wakeAll = () => rests.clear();

const statusOf = (error: unknown) =>
  Number((error as { status?: number } | null)?.status);

const messageOf = (error: unknown) =>
  String((error as Error | null)?.message ?? "");

export function failureReason(error: unknown): FailureReason {
  const status = statusOf(error);
  const text = typeof error === "string" ? error : messageOf(error);
  const name = (error as Error | null)?.name;
  if (name === "EmptyReplyError") return "empty";
  if (status === 429)
    return /per ?day|perday|daily|free-models-per-day|\bTPD\b|\bRPD\b/i.test(
      text,
    )
      ? "day_limit"
      : "minute_limit";
  if (status === 504 || /timed? ?out|aborted/i.test(text)) return "timeout";
  if (status === 401 || status === 402 || status === 403) return "access";
  if (status === 404 || status === 410) return "missing";
  if (status === 400 || status === 409 || status === 422) return "rejected";
  if (status >= 500) return "overloaded";
  return "other";
}

function nextMidnight(timeZone: string, now: number) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const read = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const passed =
    (read("hour") * 3600 + read("minute") * 60 + read("second")) * 1000;
  return now + 24 * 60 * MINUTE - passed;
}

function retryAfter(error: unknown) {
  const text = messageOf(error);
  const found =
    /(?:retry in|try again in|retryDelay"?:\s*"?)\s*(?:(\d+)m(?!s))?\s*([\d.]+)s/i.exec(
      text,
    );
  return found
    ? (Number(found[1] ?? 0) * 60 + Number(found[2])) * 1000
    : undefined;
}

export function restFor(
  model: string,
  reason: FailureReason,
  error?: unknown,
  now = Date.now(),
): number {
  if (reason === "day_limit")
    return (
      nextMidnight(
        providerOf(model) === "gemini" ? "America/Los_Angeles" : "UTC",
        now,
      ) - now
    );
  if (reason === "minute_limit")
    return Math.min(Math.max(retryAfter(error) ?? MINUTE, 5_000), 60 * MINUTE);
  if (reason === "missing" || reason === "access") return 60 * MINUTE;
  if (reason === "overloaded" || reason === "timeout") return 3 * MINUTE;
  if (reason === "empty") return MINUTE;
  return 0;
}

const seconds = (value: string | null) => {
  const found = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?$/.exec(
    value ?? "",
  );
  if (!found) return 0;
  return (
    Number(found[1] ?? 0) * 3600 +
    Number(found[2] ?? 0) * 60 +
    Number(found[3] ?? 0) / (found[4] === "ms" ? 1000 : 1)
  );
};

@Injectable()
export class ModelHealth {
  private syncedAt = 0;

  constructor(@Optional() private readonly cache?: RedisCacheService) {}

  async sync() {
    if (!this.cache || Date.now() - this.syncedAt < SYNC_MS) return;
    this.syncedAt = Date.now();
    const saved = await this.cache
      .get<Record<string, number>>(KEY)
      .catch(() => null);
    for (const [model, until] of Object.entries(saved ?? {}))
      if (typeof until === "number" && until > (rests.get(model) ?? Date.now()))
        rests.set(model, until);
  }

  failed(model: string, error: unknown): FailureReason {
    const reason = failureReason(error);
    this.rest(
      reason === "day_limit" && isPooled(model) ? FREE_POOL : model,
      restFor(model, reason, error),
    );
    return reason;
  }

  answered(model: string) {
    if (rests.delete(model)) void this.share();
  }

  limits(model: string, headers: { get(name: string): string | null }) {
    const left = (kind: string) => {
      const value = headers.get(`x-ratelimit-remaining-${kind}`);
      return value === null || value === "" ? undefined : Number(value);
    };
    const reset = (kind: string) =>
      seconds(headers.get(`x-ratelimit-reset-${kind}`)) * 1000;
    if (left("requests") === 0) this.rest(model, reset("requests"));
    else if ((left("tokens") ?? Infinity) < 2_500)
      this.rest(model, reset("tokens"));
  }

  private rest(model: string, ms: number) {
    if (ms <= 0) return;
    const until = Date.now() + ms;
    if (until <= (rests.get(model) ?? 0)) return;
    rests.set(model, until);
    void this.share();
  }

  private async share() {
    if (!this.cache) return;
    const now = Date.now();
    const open = [...rests]
      .filter(([, until]) => until > now)
      .sort((a, b) => b[1] - a[1])
      .slice(0, FIELD_LIMIT);
    const longest = open[0] ? open[0][1] - now : MINUTE;
    await this.cache
      .set(KEY, Object.fromEntries(open), Math.ceil(longest / 1000))
      .catch(() => undefined);
  }
}
