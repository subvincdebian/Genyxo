import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import type { DataSource } from "typeorm";
import { FUNNEL_STEPS } from "../analytics/funnel-events";
import { PricingService } from "../chat/pricing.service";
import { RedisCacheService } from "../common/redis-cache.service";
import { PACKS } from "../payment/packs";
import { STALE_ORDER_MS } from "../transactions/order-expiry";
import { AiUsageService, CREDIT_PRICE } from "./ai-usage.service";
import {
  DailyMetrics,
  PAID_ORDER,
  type MetricRow,
} from "./daily-metrics.service";
import {
  DAY_MS,
  dayOf,
  dayStart,
  daysBetween,
  type Period,
  shiftDay,
} from "./days";
import { Dialect } from "./dialect";

const COHORT_WEEKS = 8;
const SMALL_GROUP = 5;
const MICROS = 1_000_000;
const REMEMBER_SECONDS = 60;

type Raw = Record<string, string | number | null>;
type Totals = Record<string, number | null>;

export interface Compared {
  value: number | null;
  previous: number | null;
}

const number = (value: unknown) => Number(value ?? 0);
const share = (part: number | null, whole: number | null) =>
  part === null || !whole ? null : part / whole;

function byDay(rows: MetricRow[], days: string[], key: string, dimension = "") {
  const values = new Map(
    rows
      .filter((row) => row.key === key && row.dimension === dimension)
      .map((row) => [row.day, row.value]),
  );
  return days.map((day) => values.get(day) ?? 0);
}

const total = (rows: MetricRow[], key: string) =>
  rows.reduce(
    (sum, row) =>
      row.key === key && row.dimension === "" ? sum + row.value : sum,
    0,
  );

function byDimension(rows: MetricRow[], key: string) {
  const values = new Map<string, number>();
  for (const row of rows)
    if (row.key === key && row.dimension)
      values.set(row.dimension, (values.get(row.dimension) ?? 0) + row.value);
  return [...values.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

const latest = (rows: MetricRow[], key: string, day: string) =>
  rows.find((row) => row.day === day && row.key === key)?.value ?? 0;

const average = (values: number[]) =>
  values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;

@Injectable()
export class ProductMetrics {
  private readonly sql: Dialect;

  constructor(
    @InjectDataSource() source: DataSource,
    private readonly daily: DailyMetrics,
    private readonly usage: AiUsageService,
    private readonly pricing: PricingService,
    private readonly cache: RedisCacheService,
  ) {
    this.sql = new Dialect(source);
  }

  private async remembered<Result extends object>(
    name: string,
    period: Period,
    build: () => Promise<Result>,
  ): Promise<Result & { period: Period; updatedAt: string }> {
    const key = `insight:${name}:${period.from}:${period.to}`;
    const known = await this.cache.get<
      Result & { period: Period; updatedAt: string }
    >(key);
    if (known) return known;
    const result = {
      ...(await build()),
      period,
      updatedAt: new Date().toISOString(),
    };
    await this.cache.set(key, result, REMEMBER_SECONDS);
    return result;
  }

  private both(period: Period) {
    return Promise.all([
      this.daily.range(period.from, period.to),
      this.daily.range(period.previousFrom, period.previousTo),
    ]);
  }

  private compare(now: Totals, before: Totals, hasBefore: boolean) {
    return Object.fromEntries(
      Object.entries(now).map(([key, value]) => [
        key,
        { value, previous: hasBefore ? (before[key] ?? null) : null },
      ]),
    ) as Record<string, Compared>;
  }

  private async hasBefore(period: Period) {
    const first = await this.daily.firstDay();
    return Boolean(first && first <= period.previousTo);
  }

  private async sinces() {
    const [[activity], [usage]] = await Promise.all([
      this.sql.rows<Raw>(
        `SELECT ${this.sql.day('MIN("day")')} AS "day" FROM activity_daily`,
      ),
      this.sql.rows<Raw>(
        `SELECT ${this.sql.day('MIN("day")')} AS "day" FROM ai_usage_daily`,
      ),
    ]);
    return {
      activity: activity?.day ? String(activity.day) : null,
      aiCost: usage?.day ? String(usage.day) : null,
    };
  }

  private async aiByDay(from: string, to: string) {
    return this.sql.rows<Raw>(
      `SELECT ${this.sql.day('"day"')} AS "day", SUM("costMicros") AS "cost", SUM("answers") AS "answers", SUM("errors") AS "errors", SUM("firstTokenMs") AS "ms", SUM("firstTokenCount") AS "timed" FROM ai_usage_daily WHERE "day" BETWEEN ? AND ? GROUP BY 1`,
      [from, to],
    );
  }

  private money(
    rows: MetricRow[],
    distinct: { active: number; buyers: number },
    ai: Raw[],
  ): Totals {
    const revenue = total(rows, "revenue");
    const refunds = total(rows, "refunds");
    const net = revenue - refunds;
    const orders = total(rows, "orders");
    const aiCost = ai.reduce((sum, row) => sum + number(row.cost), 0) / MICROS;
    return {
      revenue,
      refunds,
      net,
      orders,
      payingUsers: distinct.buyers,
      conversion: share(distinct.buyers, distinct.active),
      averageOrder: share(revenue, orders),
      arpu: share(net, distinct.active),
      arppu: share(net, distinct.buyers),
      repeatOrders: total(rows, "repeat_orders"),
      repeatShare: share(total(rows, "repeat_orders"), orders),
      aiCost: ai.length ? aiCost : null,
      margin: ai.length && net > 0 ? (net - aiCost) / net : null,
      creditsSold: total(rows, "credits_sold"),
      creditsSpent: total(rows, "credits_spent"),
      creditsGiven: total(rows, "credits_given"),
    };
  }

  private people(rows: MetricRow[], days: string[]): Totals {
    const last = days[days.length - 1];
    const mau = latest(rows, "mau", last);
    const dau = average(byDay(rows, days, "dau"));
    const newUsers = total(rows, "new_users");
    return {
      dau,
      wau: latest(rows, "wau", last),
      mau,
      stickiness: share(dau, mau),
      newUsers,
      activation: share(total(rows, "activated"), newUsers),
      referred: total(rows, "new_referred"),
      messages: total(rows, "messages"),
      chats: total(rows, "chats"),
    };
  }

  private costSeries(ai: Raw[], days: string[]) {
    const costs = new Map(
      ai.map((row) => [String(row.day), number(row.cost) / MICROS]),
    );
    return days.map((day) => costs.get(day) ?? 0);
  }

  private netSeries(rows: MetricRow[], days: string[]) {
    const refunds = byDay(rows, days, "refunds");
    return byDay(rows, days, "revenue").map(
      (value, index) => value - refunds[index],
    );
  }

  async overview(period: Period) {
    return this.remembered("overview", period, async () => {
      const [
        [rows, before],
        now,
        previous,
        ai,
        aiBefore,
        since,
        hasBefore,
        [credits],
        [tickets],
      ] = await Promise.all([
        this.both(period),
        this.daily.distinct(period.from, period.to),
        this.daily.distinct(period.previousFrom, period.previousTo),
        this.aiByDay(period.from, period.to),
        this.aiByDay(period.previousFrom, period.previousTo),
        this.sinces(),
        this.hasBefore(period),
        this.sql.rows<Raw>('SELECT SUM("credits") AS "total" FROM users'),
        this.sql.rows<Raw>(
          `SELECT COUNT(*) AS "total" FROM support_tickets WHERE "status" <> 'CLOSED'`,
        ),
      ]);
      const days = daysBetween(period.from, period.to);
      return {
        since,
        totals: this.compare(
          {
            ...this.people(rows, days),
            ...this.money(rows, now, ai),
            creditsLeft: number(credits?.total),
            openTickets: number(tickets?.total),
          },
          {
            ...this.people(
              before,
              daysBetween(period.previousFrom, period.previousTo),
            ),
            ...this.money(before, previous, aiBefore),
            creditsLeft: null,
            openTickets: null,
          },
          hasBefore,
        ),
        days,
        series: {
          dau: byDay(rows, days, "dau"),
          wau: byDay(rows, days, "wau"),
          mau: byDay(rows, days, "mau"),
          newUsers: byDay(rows, days, "new_users"),
          net: this.netSeries(rows, days),
          aiCost: this.costSeries(ai, days),
        },
      };
    });
  }

  async growth(period: Period) {
    return this.remembered("growth", period, async () => {
      const [[rows, before], cohorts, funnel, [referrals], since, hasBefore] =
        await Promise.all([
          this.both(period),
          this.cohorts(),
          this.funnel(period),
          this.sql.rows<Raw>(
            'SELECT COUNT(*) AS "invited", SUM(CASE WHEN "isReferralPaid" THEN 1 ELSE 0 END) AS "paid" FROM users WHERE "referrerId" IS NOT NULL',
          ),
          this.sinces(),
          this.hasBefore(period),
        ]);
      const days = daysBetween(period.from, period.to);
      return {
        since,
        totals: this.compare(
          this.people(rows, days),
          this.people(
            before,
            daysBetween(period.previousFrom, period.previousTo),
          ),
          hasBefore,
        ),
        days,
        series: {
          newUsers: byDay(rows, days, "new_users"),
          activated: byDay(rows, days, "activated"),
          referred: byDay(rows, days, "new_referred"),
          web: byDay(rows, days, "active_surface", "web"),
          desktop: byDay(rows, days, "active_surface", "desktop"),
          api: byDay(rows, days, "active_surface", "api"),
        },
        cohorts,
        funnel,
        referrals: {
          invited: number(referrals?.invited),
          bought: number(referrals?.paid),
        },
      };
    });
  }

  private async funnel(period: Period) {
    const rows = await this.sql.rows<Raw>(
      `SELECT "event" AS "event", "label" AS "label", SUM("count") AS "total" FROM funnel_daily WHERE "day" BETWEEN ? AND ? GROUP BY 1, 2`,
      [period.from, period.to],
    );
    return FUNNEL_STEPS.map((step) => ({
      event: step.event,
      label: step.label ?? null,
      count: rows
        .filter(
          (row) =>
            row.event === step.event &&
            (step.label === undefined || row.label === step.label),
        )
        .reduce((sum, row) => sum + number(row.total), 0),
    }));
  }

  async cohorts() {
    const thisWeek = weekOf(dayOf(Date.now()));
    const first = shiftDay(thisWeek, -7 * (COHORT_WEEKS - 1));
    const [sizes, active] = await Promise.all([
      this.sql.rows<Raw>(
        `SELECT ${this.sql.week('u."createdAt"')} AS "week", COUNT(*) AS "size" FROM users u WHERE u."createdAt" >= ? GROUP BY 1`,
        [dayStart(first)],
      ),
      this.sql.rows<Raw>(
        `SELECT ${this.sql.week('u."createdAt"')} AS "week", ${this.sql.week('a."day"')} AS "active", COUNT(DISTINCT u."id") AS "people" FROM users u JOIN activity_daily a ON a."userId" = u."id" WHERE u."createdAt" >= ? AND a."day" >= ? GROUP BY 1, 2`,
        [dayStart(first), first],
      ),
    ]);
    return Array.from({ length: COHORT_WEEKS }, (_, index) => {
      const week = shiftDay(first, index * 7);
      const size = number(sizes.find((row) => row.week === week)?.size);
      return {
        week,
        size,
        weeks: Array.from({ length: COHORT_WEEKS - index }, (_item, offset) => {
          const day = shiftDay(week, offset * 7);
          return number(
            active.find((row) => row.week === week && row.active === day)
              ?.people,
          );
        }),
      };
    });
  }

  async revenue(period: Period) {
    return this.remembered("revenue", period, async () => {
      const [
        [rows, before],
        now,
        previous,
        ai,
        aiBefore,
        since,
        hasBefore,
        [credits],
      ] = await Promise.all([
        this.both(period),
        this.daily.distinct(period.from, period.to),
        this.daily.distinct(period.previousFrom, period.previousTo),
        this.aiByDay(period.from, period.to),
        this.aiByDay(period.previousFrom, period.previousTo),
        this.sinces(),
        this.hasBefore(period),
        this.sql.rows<Raw>('SELECT SUM("credits") AS "total" FROM users'),
      ]);
      const days = daysBetween(period.from, period.to);
      const sales = new Map(
        byDimension(rows, "orders_pack").map((row) => [row.name, row.value]),
      );
      return {
        since,
        totals: this.compare(
          {
            ...this.money(rows, now, ai),
            creditsLeft: number(credits?.total),
          },
          { ...this.money(before, previous, aiBefore), creditsLeft: null },
          hasBefore,
        ),
        days,
        series: {
          revenue: byDay(rows, days, "revenue"),
          refunds: byDay(rows, days, "refunds"),
          net: this.netSeries(rows, days),
          orders: byDay(rows, days, "orders"),
          aiCost: this.costSeries(ai, days),
          creditsSold: byDay(rows, days, "credits_sold"),
          creditsSpent: byDay(rows, days, "credits_spent"),
          creditsGiven: byDay(rows, days, "credits_given"),
        },
        packs: byDimension(rows, "revenue_pack").map((row) => ({
          name: PACKS[Number(row.name)]?.name ?? "Other",
          revenue: row.value,
          orders: sales.get(row.name) ?? 0,
        })),
        providers: byDimension(rows, "revenue_provider").map((row) => ({
          name: row.name,
          revenue: row.value,
        })),
      };
    });
  }

  private async models(from: string, to: string) {
    const rows = await this.sql.rows<Raw>(
      `SELECT "model" AS "model", "kind" AS "kind", SUM("answers") AS "answers", SUM("errors") AS "errors", SUM("inputTokens") AS "input", SUM("outputTokens") AS "output", SUM("cachedTokens") AS "cached", SUM("firstTokenMs") AS "ms", SUM("firstTokenCount") AS "timed", SUM("costMicros") AS "cost" FROM ai_usage_daily WHERE "day" BETWEEN ? AND ? GROUP BY 1, 2`,
      [from, to],
    );
    return rows.map((row) => ({
      model: String(row.model),
      kind: String(row.kind),
      answers: number(row.answers),
      errors: number(row.errors),
      inputTokens: number(row.input),
      outputTokens: number(row.output),
      cachedTokens: number(row.cached),
      firstTokenMs: share(number(row.ms), number(row.timed)),
      cost: number(row.cost) / MICROS,
    }));
  }

  async prices(period: Period) {
    return this.remembered("prices", period, async () => {
      const [[rows], models, since] = await Promise.all([
        this.both(period),
        this.models(period.from, period.to),
        this.sinces(),
      ]);
      const orders = new Map(
        byDimension(rows, "orders_pack").map((row) => [row.name, row.value]),
      );
      const revenue = new Map(
        byDimension(rows, "revenue_pack").map((row) => [row.name, row.value]),
      );
      const answers = new Map(
        byDimension(rows, "answers").map((row) => [row.name, row.value]),
      );
      const used = new Map(models.map((row) => [row.model, row]));
      return {
        since,
        creditPrice: CREDIT_PRICE,
        packs: Object.entries(PACKS).map(([id, pack]) => ({
          id: Number(id),
          name: pack.name,
          price: pack.price,
          credits: pack.credits,
          creditPrice: pack.price / pack.credits,
          orders: orders.get(id) ?? 0,
          revenue: revenue.get(id) ?? 0,
        })),
        models: this.pricing
          .listModels()
          .map((model) => {
            const metered = used.get(model.id);
            const cost =
              metered && metered.answers
                ? metered.cost / metered.answers
                : null;
            const income = model.cost * CREDIT_PRICE;
            return {
              id: model.id,
              type: model.type,
              credits: model.cost,
              answers: answers.get(model.id) ?? 0,
              cost,
              margin:
                cost !== null && income > 0 ? (income - cost) / income : null,
            };
          })
          .sort((a, b) => b.answers - a.answers || b.credits - a.credits),
      };
    });
  }

  async ai(period: Period) {
    return this.remembered("ai", period, async () => {
      const [
        [rows, before],
        models,
        ai,
        aiBefore,
        since,
        hasBefore,
        media,
        limits,
        spentToday,
        failures,
      ] = await Promise.all([
        this.both(period),
        this.models(period.from, period.to),
        this.aiByDay(period.from, period.to),
        this.aiByDay(period.previousFrom, period.previousTo),
        this.sinces(),
        this.hasBefore(period),
        this.sql.rows<Raw>(
          `SELECT "kind" AS "kind", COUNT(*) AS "total", SUM(CASE WHEN "status" = 'failed' THEN 1 ELSE 0 END) AS "failed" FROM generated_media WHERE "createdAt" >= ? AND "createdAt" < ? GROUP BY 1`,
          [
            dayStart(period.from),
            new Date(dayStart(period.to).getTime() + DAY_MS),
          ],
        ),
        this.usage.limits(),
        this.usage.spentToday(),
        this.sql.rows<Raw>(
          `SELECT "model" AS "model", "reason" AS "reason", SUM("total") AS "total" FROM ai_failures_daily WHERE "day" BETWEEN ? AND ? GROUP BY 1, 2 ORDER BY 3 DESC`,
          [period.from, period.to],
        ),
      ]);
      const days = daysBetween(period.from, period.to);
      const totals = (source: MetricRow[], usage: Raw[]): Totals => {
        const sum = (key: string) =>
          usage.reduce((value, row) => value + number(row[key]), 0);
        const calls = sum("answers") + sum("errors");
        return {
          messages: total(source, "messages"),
          chats: total(source, "chats"),
          errorShare: share(sum("errors"), calls),
          firstTokenMs: share(sum("ms"), sum("timed")),
          aiCost: usage.length ? sum("cost") / MICROS : null,
          answerCost: usage.length
            ? share(sum("cost") / MICROS, sum("answers"))
            : null,
        };
      };
      return {
        since,
        totals: this.compare(
          totals(rows, ai),
          totals(before, aiBefore),
          hasBefore,
        ),
        days,
        series: {
          messages: byDay(rows, days, "messages"),
          chats: byDay(rows, days, "chats"),
          aiCost: this.costSeries(ai, days),
        },
        share: byDimension(rows, "answers"),
        models: models.sort((a, b) => b.cost - a.cost || b.answers - a.answers),
        media: media.map((row) => ({
          kind: String(row.kind),
          total: number(row.total),
          failed: number(row.failed),
        })),
        failures: failures.map((row) => ({
          model: String(row.model),
          reason: String(row.reason),
          total: number(row.total),
        })),
        spend: { ...limits, todayUsd: spentToday },
      };
    });
  }

  async board(period: Period) {
    const [overview, revenue, growth] = await Promise.all([
      this.overview(period),
      this.revenue(period),
      this.growth(period),
    ]);
    const hide = (value: number | null) =>
      value !== null && value > 0 && value < SMALL_GROUP ? null : value;
    const counted = new Set(["dau", "wau", "mau", "newUsers", "payingUsers"]);
    const fewBuyers = (item: Compared) => ({
      value: hide(item.value),
      previous: hide(item.previous),
    });
    const pick = (keys: string[]) =>
      Object.fromEntries(
        keys.map((key) => [
          key,
          counted.has(key)
            ? fewBuyers(overview.totals[key])
            : overview.totals[key],
        ]),
      );
    const ordersByWeek = new Map(
      weekly(revenue.days, revenue.series.orders, (value) => value).map(
        (row) => [row.week, row.value],
      ),
    );
    const money = ["revenue", "net", "aiCost", "margin", "conversion"];
    const buyers = fewBuyers(overview.totals.payingUsers);
    const covered = (key: string) => ({
      value: buyers.value === null ? null : overview.totals[key].value,
      previous: buyers.previous === null ? null : overview.totals[key].previous,
    });
    return {
      period,
      updatedAt: overview.updatedAt,
      since: overview.since,
      totals: {
        ...pick(["dau", "wau", "mau", "stickiness", "newUsers", "payingUsers"]),
        activation:
          hide(overview.totals.newUsers.value) === null
            ? { value: null, previous: null }
            : overview.totals.activation,
        ...Object.fromEntries(money.map((key) => [key, covered(key)])),
      } as Record<string, Compared>,
      days: overview.days,
      series: {
        mau: overview.series.mau.map(hide),
        newUsers: weekly(growth.days, growth.series.newUsers, hide),
        net:
          buyers.value === null
            ? null
            : weekly(revenue.days, revenue.series.net, (value, week) =>
                hide(ordersByWeek.get(week) ?? 0) === null ? null : value,
              ),
      },
      cohorts: growth.cohorts.map((cohort) => {
        const size = hide(cohort.size);
        return {
          week: cohort.week,
          size,
          weeks: cohort.weeks.map((people) =>
            size === null || !size
              ? null
              : people < SMALL_GROUP
                ? null
                : people / size,
          ),
        };
      }),
    };
  }

  async attention() {
    const now = Date.now();
    const [[payments], [tickets], limits, spent] = await Promise.all([
      this.sql.rows<Raw>(
        `SELECT COUNT(*) AS "total" FROM transactions WHERE "type" = 'PURCHASE' AND "provider" = 'NOWPAYMENTS' AND "status" IN ('CONFIRMING', 'PARTIALLY_PAID') AND "createdAt" < ? AND "createdAt" > ?`,
        [new Date(now - 3 * 60 * 60_000), new Date(now - 60 * DAY_MS)],
      ),
      this.sql.rows<Raw>(
        `SELECT COUNT(*) AS "total" FROM support_tickets WHERE "status" = 'OPEN' AND "updatedAt" < ?`,
        [new Date(now - STALE_ORDER_MS)],
      ),
      this.usage.limits(),
      this.usage.spentToday(),
    ]);
    return {
      stuckPayments: number(payments?.total),
      oldTickets: number(tickets?.total),
      spend: { ...limits, todayUsd: spent },
    };
  }

  async paidOrdersOf(userId: number) {
    const [row] = await this.sql.rows<Raw>(
      `SELECT COUNT(*) AS "orders", SUM(o."amount") AS "amount" FROM transactions o WHERE ${PAID_ORDER} AND o."userId" = ?`,
      [userId],
    );
    return { orders: number(row?.orders), amount: number(row?.amount) };
  }
}

export function weekOf(day: string) {
  const weekday = (dayStart(day).getUTCDay() + 6) % 7;
  return shiftDay(day, -weekday);
}

function weekly(
  days: string[],
  values: number[],
  shown: (value: number, week: string) => number | null,
) {
  const weeks = new Map<string, number>();
  days.forEach((day, index) => {
    const week = weekOf(day);
    weeks.set(week, (weeks.get(week) ?? 0) + values[index]);
  });
  return [...weeks].map(([week, value]) => ({
    week,
    value: shown(value, week),
  }));
}
