import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { Between, In, Not, type DataSource } from "typeorm";
import { RedisCacheService } from "../common/redis-cache.service";
import { MetricDaily } from "./daily.entity";
import { DAY_MS, dayOf, dayStart, daysBetween, shiftDay } from "./days";
import { Dialect } from "./dialect";

export interface MetricRow {
  day: string;
  key: string;
  dimension: string;
  value: number;
}

const CLOSED = "closed";
const CREDITS_LEFT = "credits_left";
const CHUNK_DAYS = 31;
const RECOUNT_DAYS = 8;
const TODAY_SECONDS = 60;

export const PAID_ORDER = `o."type" = 'PURCHASE' AND o."status" = 'APPROVED' AND o."provider" <> 'ADMIN_MANUAL' AND o."amount" > 0`;
const REFUND = `r."provider" = 'INTERNAL' AND r."description" = CONCAT('Refund of order ', o."id") AND r."userId" = o."userId"`;

type Counted = Record<string, string | number | null>;

@Injectable()
export class DailyMetrics {
  private readonly sql: Dialect;
  private oldest?: { day: string | null; until: number };

  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly cache: RedisCacheService,
  ) {
    this.sql = new Dialect(source);
  }

  async firstDay() {
    if (this.oldest && this.oldest.until > Date.now()) return this.oldest.day;
    const rows = await this.sql.rows<{ day: string | null }>(
      ["users", "messages", "transactions"]
        .map(
          (table) =>
            `SELECT ${this.sql.day('MIN("createdAt")')} AS "day" FROM ${table}`,
        )
        .join(" UNION ALL "),
    );
    const day =
      rows
        .flatMap((row) => row.day ?? [])
        .sort()
        .at(0) ?? null;
    this.oldest = { day, until: Date.now() + 10 * 60_000 };
    return day;
  }

  async range(from: string, to: string): Promise<MetricRow[]> {
    const today = dayOf(Date.now());
    const first = await this.firstDay();
    if (!first) return [];
    const start = from < first ? first : from;
    const yesterday = shiftDay(today, -1);
    const end = to < yesterday ? to : yesterday;
    if (start <= end) await this.close(start, end);
    const saved =
      start <= end
        ? await this.source.getRepository(MetricDaily).find({
            where: { day: Between(start, end), key: Not(CLOSED) },
          })
        : [];
    const rows = saved.map((row) => ({ ...row, value: Number(row.value) }));
    return to >= today && from <= today
      ? [...rows, ...(await this.today(today))]
      : rows;
  }

  private async today(day: string) {
    const key = `metrics_today:${day}`;
    const known = await this.cache.get<MetricRow[]>(key);
    if (known) return known;
    const rows = await this.count(day, day);
    await this.cache.set(key, rows, TODAY_SECONDS);
    return rows;
  }

  private async close(from: string, to: string) {
    const closed = await this.source.getRepository(MetricDaily).find({
      where: { day: Between(from, to), key: CLOSED },
      select: { day: true, key: true, dimension: true },
    });
    const done = new Set(closed.map((row) => row.day));
    let chunk: string[] = [];
    for (const day of daysBetween(from, to)) {
      if (!done.has(day)) chunk.push(day);
      if (chunk.length && (done.has(day) || chunk.length === CHUNK_DAYS)) {
        await this.recount(chunk[0], chunk[chunk.length - 1]);
        chunk = [];
      }
    }
    if (chunk.length) await this.recount(chunk[0], chunk[chunk.length - 1]);
  }

  async recount(from: string, to: string) {
    const rows = await this.count(from, to);
    const marks = daysBetween(from, to).map((day) => ({
      day,
      key: CLOSED,
      dimension: "",
      value: 1,
    }));
    await this.source.transaction(async (manager) => {
      await manager.delete(MetricDaily, {
        day: Between(from, to),
        key: Not(CREDITS_LEFT),
      });
      const all = [...rows, ...marks];
      for (let index = 0; index < all.length; index += 500)
        await manager
          .createQueryBuilder()
          .insert()
          .into(MetricDaily)
          .values(all.slice(index, index + 500))
          .orUpdate(["value"], ["day", "metric", "dimension"])
          .execute();
    });
  }

  async maintain(now = Date.now()) {
    const yesterday = shiftDay(dayOf(now), -1);
    const first = await this.firstDay();
    if (!first || first > yesterday) return 0;
    const recent = shiftDay(yesterday, 1 - RECOUNT_DAYS);
    await this.recount(first > recent ? first : recent, yesterday);
    if (first < recent) await this.close(first, shiftDay(recent, -1));
    const [{ total }] = await this.sql.rows<{ total: string | number | null }>(
      'SELECT SUM("credits") AS "total" FROM users',
    );
    await this.source
      .createQueryBuilder()
      .insert()
      .into(MetricDaily)
      .values({
        day: yesterday,
        key: CREDITS_LEFT,
        dimension: "",
        value: Number(total ?? 0),
      })
      .orUpdate(["value"], ["day", "metric", "dimension"])
      .execute();
    return this.source
      .getRepository(MetricDaily)
      .count({ where: { key: In([CLOSED]) } });
  }

  private async count(from: string, to: string): Promise<MetricRow[]> {
    const start = dayStart(from);
    const end = dayStart(shiftDay(to, 1));
    const d = (column: string) => this.sql.day(column);
    const between = [start, end];
    const [
      people,
      questions,
      chats,
      answers,
      active,
      surfaces,
      spans,
      orders,
      refunds,
      credits,
      tickets,
    ] = await Promise.all([
      this.sql.rows<Counted>(
        `SELECT ${d('u."createdAt"')} AS "day", COUNT(*) AS "new_users", SUM(CASE WHEN u."referrerId" IS NOT NULL THEN 1 ELSE 0 END) AS "new_referred", SUM(CASE WHEN EXISTS (SELECT 1 FROM messages m WHERE m."userId" = u."id" AND m."sender" = 'user' AND m."createdAt" < u."createdAt" + INTERVAL '1' DAY) THEN 1 ELSE 0 END) AS "activated" FROM users u WHERE u."createdAt" >= ? AND u."createdAt" < ? GROUP BY 1`,
        between,
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('m."createdAt"')} AS "day", COUNT(*) AS "messages" FROM messages m WHERE m."sender" = 'user' AND m."createdAt" >= ? AND m."createdAt" < ? GROUP BY 1`,
        between,
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('c."createdAt"')} AS "day", COUNT(*) AS "chats" FROM conversation c WHERE c."createdAt" >= ? AND c."createdAt" < ? GROUP BY 1`,
        between,
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('m."createdAt"')} AS "day", m."model" AS "dimension", COUNT(*) AS "answers" FROM messages m WHERE m."sender" = 'bot' AND m."createdAt" >= ? AND m."createdAt" < ? GROUP BY 1, 2`,
        between,
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('a."day"')} AS "day", COUNT(DISTINCT a."userId") AS "dau" FROM activity_daily a WHERE a."day" BETWEEN ? AND ? GROUP BY 1`,
        [from, to],
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('a."day"')} AS "day", a."surface" AS "dimension", COUNT(*) AS "active_surface" FROM activity_daily a WHERE a."day" BETWEEN ? AND ? GROUP BY 1, 2`,
        [from, to],
      ),
      this.windows(daysBetween(from, to)),
      this.sql.rows<Counted>(
        `SELECT ${d('o."createdAt"')} AS "day", o."packId" AS "pack", o."provider" AS "provider", COUNT(*) AS "orders", SUM(o."amount") AS "revenue", SUM(o."creditsAmount") AS "credits_sold", SUM(CASE WHEN EXISTS (SELECT 1 FROM transactions e WHERE e."userId" = o."userId" AND e."id" < o."id" AND e."type" = 'PURCHASE' AND e."status" = 'APPROVED' AND e."provider" <> 'ADMIN_MANUAL' AND e."amount" > 0) THEN 1 ELSE 0 END) AS "repeat_orders" FROM transactions o WHERE ${PAID_ORDER} AND o."createdAt" >= ? AND o."createdAt" < ? GROUP BY 1, 2, 3`,
        between,
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('r."createdAt"')} AS "day", SUM(o."amount") AS "refunds", COUNT(*) AS "refund_orders" FROM transactions r JOIN transactions o ON ${REFUND} WHERE r."type" = 'SPEND' AND r."createdAt" >= ? AND r."createdAt" < ? GROUP BY 1`,
        between,
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('t."createdAt"')} AS "day", SUM(CASE WHEN t."provider" = 'ADMIN_MANUAL' THEN t."creditsAmount" ELSE 0 END) AS "credits_given", SUM(CASE WHEN t."type" = 'SPEND' AND COALESCE(t."description", '') NOT LIKE 'Refund of order %' THEN -t."creditsAmount" ELSE 0 END) AS "credits_spent" FROM transactions t WHERE t."status" = 'APPROVED' AND t."createdAt" >= ? AND t."createdAt" < ? GROUP BY 1`,
        between,
      ),
      this.sql.rows<Counted>(
        `SELECT ${d('s."createdAt"')} AS "day", COUNT(*) AS "tickets" FROM support_tickets s WHERE s."createdAt" >= ? AND s."createdAt" < ? GROUP BY 1`,
        between,
      ),
    ]);
    return merge([
      ...[
        people,
        questions,
        chats,
        answers,
        active,
        surfaces,
        spans,
        refunds,
        credits,
        tickets,
      ].flatMap((rows) => rows.flatMap(spread)),
      ...orders.flatMap(byOrder),
    ]);
  }

  private async windows(days: string[]) {
    const line = this.sql.postgres
      ? 'SELECT CAST(? AS date) AS "day", CAST(? AS date) AS "week", CAST(? AS date) AS "month"'
      : 'SELECT CAST(? AS DATE) AS "day", CAST(? AS DATE) AS "week", CAST(? AS DATE) AS "month"';
    return this.sql.rows<Counted>(
      `SELECT ${this.sql.day('d."day"')} AS "day", COUNT(DISTINCT CASE WHEN a."day" >= d."week" THEN a."userId" END) AS "wau", COUNT(DISTINCT a."userId") AS "mau" FROM (${days.map(() => line).join(" UNION ALL ")}) d JOIN activity_daily a ON a."day" BETWEEN d."month" AND d."day" GROUP BY 1`,
      days.flatMap((day) => [day, shiftDay(day, -6), shiftDay(day, -29)]),
    );
  }

  async distinct(from: string, to: string) {
    const [[active], [buyers]] = await Promise.all([
      this.sql.rows<Counted>(
        'SELECT COUNT(DISTINCT "userId") AS "total" FROM activity_daily WHERE "day" BETWEEN ? AND ?',
        [from, to],
      ),
      this.sql.rows<Counted>(
        `SELECT COUNT(DISTINCT o."userId") AS "total" FROM transactions o WHERE ${PAID_ORDER} AND o."createdAt" >= ? AND o."createdAt" < ?`,
        [dayStart(from), new Date(dayStart(to).getTime() + DAY_MS)],
      ),
    ]);
    return {
      active: Number(active?.total ?? 0),
      buyers: Number(buyers?.total ?? 0),
    };
  }
}

function spread(row: Counted): MetricRow[] {
  const { day, dimension, ...values } = row;
  return Object.entries(values).map(([key, value]) => ({
    day: String(day),
    key,
    dimension: String(dimension ?? "").slice(0, 150),
    value: Number(value ?? 0),
  }));
}

function byOrder(row: Counted): MetricRow[] {
  const day = String(row.day);
  const line = (key: string, dimension: string, value: unknown) => ({
    day,
    key,
    dimension,
    value: Number(value ?? 0),
  });
  const pack = String(row.pack ?? "other");
  return [
    line("orders", "", row.orders),
    line("revenue", "", row.revenue),
    line("credits_sold", "", row.credits_sold),
    line("repeat_orders", "", row.repeat_orders),
    line("orders_pack", pack, row.orders),
    line("revenue_pack", pack, row.revenue),
    line("revenue_provider", String(row.provider ?? ""), row.revenue),
  ];
}

function merge(rows: MetricRow[]) {
  const totals = new Map<string, MetricRow>();
  for (const row of rows) {
    if (!row.value) continue;
    const id = JSON.stringify([row.day, row.key, row.dimension]);
    const known = totals.get(id);
    if (known) known.value += row.value;
    else totals.set(id, { ...row });
  }
  return [...totals.values()];
}
