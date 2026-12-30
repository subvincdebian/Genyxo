import { HttpException, HttpStatus, Injectable, Logger } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import type { DataSource } from "typeorm";
import { AlertsService } from "../alerts/alerts.service";
import { ModelType, PricingService } from "../chat/pricing.service";
import { RedisCacheService } from "../common/redis-cache.service";
import { PACKS } from "../payment/packs";
import { User } from "../users/user.entity";
import { AiFailureDaily, AiUsageDaily, ServiceSetting } from "./daily.entity";
import { dayOf } from "./days";

const SETTING = "ai-spend";
const SETTING_MS = 30_000;
const DAY_AND_MORE = 2 * 24 * 60 * 60;
const PRICED_INPUT = 30_000;
const PRICED_OUTPUT = 12_000;
const MICROS = 1_000_000;

export const CREDIT_PRICE = Math.min(
  ...Object.values(PACKS).map(({ price, credits }) => price / credits),
);

export interface SpendLimits {
  serviceUsd: number;
  accountUsd: number;
}

interface Reported {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  cachedContentTokenCount?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
  cost?: number;
}

interface Used {
  input: number;
  output: number;
  cached: number;
  usd: number | null;
}

interface Entry {
  model: string;
  kind: string;
  answers: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  firstTokenMs: number;
  firstTokenCount: number;
  costMicros: number;
  cachedTokens: number;
}

const whole = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

const limit = (value: unknown) => Math.round(whole(Number(value)) * 100) / 100;

export function readUsage(value: unknown): Used | null {
  if (!value || typeof value !== "object") return null;
  const usage = value as Reported;
  return {
    input: whole(usage.promptTokenCount) || whole(usage.prompt_tokens),
    output:
      whole(usage.candidatesTokenCount) +
      whole(usage.thoughtsTokenCount) +
      whole(usage.completion_tokens),
    cached:
      whole(usage.cachedContentTokenCount) ||
      whole(usage.prompt_tokens_details?.cached_tokens),
    usd: typeof usage.cost === "number" && usage.cost >= 0 ? usage.cost : null,
  };
}

export class UsageMeter {
  private readonly calls = new Map<object, Used>();

  constructor(
    private readonly service: AiUsageService,
    private readonly userId: number,
  ) {}

  read(call: object, reported: unknown) {
    const used = readUsage(reported);
    if (used) this.calls.set(call, used);
  }

  done(model: string, firstTokenMs?: number) {
    return this.finish(model, false, firstTokenMs);
  }

  failed(model: string) {
    return this.finish(model, true);
  }

  refused(model: string, reason: string) {
    return this.service.failure(model, reason);
  }

  spent(model: string) {
    return [...this.calls.values()].reduce(
      (sum, call) =>
        sum +
        (call.usd ?? this.service.estimate(model, call.input, call.output)),
      0,
    );
  }

  private finish(model: string, failed: boolean, firstTokenMs?: number) {
    const calls = [...this.calls.values()];
    return this.service.add(this.userId, model, {
      failed,
      firstTokenMs,
      input: calls.reduce((sum, call) => sum + call.input, 0),
      output: calls.reduce((sum, call) => sum + call.output, 0),
      cached: calls.reduce((sum, call) => sum + call.cached, 0),
      usd: this.spent(model),
    });
  }
}

@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);
  private remembered?: { limits: SpendLimits; until: number };

  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly pricing: PricingService,
    private readonly cache: RedisCacheService,
    private readonly alerts: AlertsService,
  ) {}

  turn(userId: number) {
    return new UsageMeter(this, userId);
  }

  estimate(model: string, input: number, output: number) {
    const config = this.pricing.getModelConfig(model);
    if (!config?.cost) return 0;
    if (config.usd)
      return (
        (input * config.usd.input + output * config.usd.output) / 1_000_000
      );
    const share =
      config.type === ModelType.TEXT
        ? Math.max(input / PRICED_INPUT, output / PRICED_OUTPUT)
        : 1;
    return share * config.cost * CREDIT_PRICE;
  }

  async note(userId: number, model: string, tokens: number) {
    await this.add(userId, model, {
      failed: false,
      input: 0,
      output: tokens,
      usd: this.estimate(model, 0, tokens),
    });
  }

  async media(userId: number, kind: string, model: string, credits: number) {
    await this.save(
      userId,
      this.entry({
        model,
        kind,
        answers: 1,
        costMicros: Math.round(credits * CREDIT_PRICE * MICROS),
      }),
    );
  }

  async add(
    userId: number,
    model: string,
    used: {
      failed: boolean;
      input: number;
      output: number;
      cached?: number;
      usd: number;
      firstTokenMs?: number;
    },
  ) {
    await this.save(
      userId,
      this.entry({
        model,
        kind: this.pricing.getModelConfig(model)?.type ?? ModelType.TEXT,
        answers: used.failed ? 0 : 1,
        errors: used.failed ? 1 : 0,
        inputTokens: Math.round(used.input),
        outputTokens: Math.round(used.output),
        firstTokenMs: Math.round(used.firstTokenMs ?? 0),
        firstTokenCount: used.firstTokenMs === undefined ? 0 : 1,
        costMicros: Math.round(used.usd * MICROS),
        cachedTokens: Math.round(used.cached ?? 0),
      }),
    );
  }

  async failure(model: string, reason: string) {
    try {
      const rows = this.source.getRepository(AiFailureDaily);
      const key = {
        day: dayOf(Date.now()),
        model: model.slice(0, 150),
        reason: reason.slice(0, 20),
      };
      await rows
        .createQueryBuilder()
        .insert()
        .values({ ...key, total: 0 })
        .orIgnore()
        .execute();
      await rows.increment(key, "total", 1);
    } catch {
      this.logger.warn("A model failure was not saved");
    }
  }

  private entry(values: Partial<Entry> & { model: string; kind: string }) {
    return {
      answers: 0,
      errors: 0,
      inputTokens: 0,
      outputTokens: 0,
      firstTokenMs: 0,
      firstTokenCount: 0,
      costMicros: 0,
      cachedTokens: 0,
      ...values,
      model: values.model.slice(0, 150),
    };
  }

  private async save(userId: number, entry: Entry) {
    try {
      const day = dayOf(Date.now());
      const { model, kind, ...counts } = entry;
      const rows = this.source.getRepository(AiUsageDaily);
      const increase = () =>
        rows
          .createQueryBuilder()
          .update()
          .set({
            answers: () => `answers + ${counts.answers}`,
            errors: () => `errors + ${counts.errors}`,
            inputTokens: () => this.plus("inputTokens", counts.inputTokens),
            outputTokens: () => this.plus("outputTokens", counts.outputTokens),
            firstTokenMs: () => this.plus("firstTokenMs", counts.firstTokenMs),
            firstTokenCount: () =>
              this.plus("firstTokenCount", counts.firstTokenCount),
            costMicros: () => this.plus("costMicros", counts.costMicros),
            cachedTokens: () => this.plus("cachedTokens", counts.cachedTokens),
          })
          .where("day = :day AND model = :model AND kind = :kind", {
            day,
            model,
            kind,
          })
          .execute();
      if (!(await increase()).affected) {
        await rows
          .createQueryBuilder()
          .insert()
          .values({ day, model, kind })
          .orIgnore()
          .execute();
        await increase();
      }
      if (counts.costMicros > 0) await this.watch(userId, counts.costMicros);
    } catch {
      this.logger.warn("AI usage was not saved");
    }
  }

  private plus(column: string, value: number) {
    return `${this.source.driver.escape(column)} + ${Number(value) || 0}`;
  }

  private accountKey(userId: number) {
    return `ai_spend:${dayOf(Date.now())}:${userId}`;
  }

  private async watch(userId: number, micros: number) {
    await this.cache.count(this.accountKey(userId), DAY_AND_MORE, micros);
    const { serviceUsd } = await this.limits();
    if (!serviceUsd) return;
    const spent = await this.spentToday();
    const share = spent / serviceUsd;
    if (share < 0.8) return;
    const level = share >= 1 ? 100 : 80;
    void this.alerts.alert({
      key: `ai-spend:${dayOf(Date.now())}:${level}`,
      severity: level === 100 ? "critical" : "warning",
      title:
        level === 100
          ? "The daily AI spend limit is reached, free answers are paused"
          : "80% of the daily AI spend limit is used",
      details: { "spent usd": spent.toFixed(2), "limit usd": serviceUsd },
      windowMinutes: 24 * 60,
    });
  }

  async spentToday() {
    const row = await this.source
      .getRepository(AiUsageDaily)
      .createQueryBuilder("u")
      .select("SUM(u.costMicros)", "total")
      .where("u.day = :day", { day: dayOf(Date.now()) })
      .getRawOne<{ total: string | number | null }>();
    return Number(row?.total ?? 0) / MICROS;
  }

  async limits(): Promise<SpendLimits> {
    if (this.remembered && this.remembered.until > Date.now())
      return this.remembered.limits;
    const saved = await this.source
      .getRepository(ServiceSetting)
      .findOne({ where: { name: SETTING } });
    const limits = {
      serviceUsd: limit(
        saved?.value.serviceUsd ?? process.env.AI_DAILY_SPEND_LIMIT_USD,
      ),
      accountUsd: limit(
        saved?.value.accountUsd ?? process.env.AI_DAILY_ACCOUNT_SPEND_LIMIT_USD,
      ),
    };
    this.remembered = { limits, until: Date.now() + SETTING_MS };
    return limits;
  }

  async setLimits(limits: SpendLimits, updatedBy: number) {
    const value = {
      serviceUsd: limit(limits.serviceUsd),
      accountUsd: limit(limits.accountUsd),
    };
    await this.source.getRepository(ServiceSetting).save({
      name: SETTING,
      value,
      updatedBy,
      updatedAt: new Date(),
    });
    this.remembered = undefined;
    return value;
  }

  async assertOpen(userId: number, cost: number) {
    if (cost > 0) return;
    const { serviceUsd, accountUsd } = await this.limits();
    if (!serviceUsd && !accountUsd) return;
    const [service, account] = await Promise.all([
      serviceUsd ? this.spentToday() : 0,
      accountUsd ? this.cache.get<number>(this.accountKey(userId)) : 0,
    ]);
    const reached =
      (serviceUsd > 0 && service >= serviceUsd) ||
      (accountUsd > 0 && Number(account ?? 0) / MICROS >= accountUsd);
    if (!reached) return;
    const user = await this.source.getRepository(User).findOne({
      where: { id: userId },
      select: ["id", "credits"],
    });
    if (Number(user?.credits ?? 0) > 0) return;
    throw new HttpException(
      "Free answers are paused until midnight UTC because today's limit is used up. Accounts with credits keep working.",
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
