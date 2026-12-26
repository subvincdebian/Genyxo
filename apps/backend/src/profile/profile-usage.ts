import type { Repository } from "typeorm";
import {
  Transaction,
  TransactionType,
  TransactionStatus,
} from "../transactions/transaction.entity";

export type UsagePeriod = 7 | 30 | 90;
export function summarizeUsage(
  rows: { day: string; credits: string | number; requests: string | number }[],
  start: Date,
  count: number,
) {
  const byDate = new Map(rows.map((row) => [row.day, row]));
  const days = Array.from({ length: count }, (_, index) => {
    const date = new Date(start.getTime() + index * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const row = byDate.get(date);
    return {
      date,
      credits: Number(row?.credits || 0),
      requests: Number(row?.requests || 0),
    };
  });
  return {
    days,
    totalCredits: days.reduce((sum, day) => sum + day.credits, 0),
    requests: days.reduce((sum, day) => sum + day.requests, 0),
  };
}

// Both the ordinary Web Profile and bounded native reader use the same ledger.
// Native callers supply an explicit master runner, so a lagging read replica
// cannot substitute balance or usage for the current Account.
export async function readAccountUsage(
  transactions: Repository<Transaction>,
  userId: number,
  period: UsagePeriod,
  options: { end?: Date; modelLimit?: number } = {},
) {
  const end = options.end ?? new Date();
  const start = new Date(
    Date.UTC(
      end.getUTCFullYear(),
      end.getUTCMonth(),
      end.getUTCDate() - period + 1,
    ),
  );
  const driver = transactions.manager.connection.options.type;
  const day =
    driver === "postgres"
      ? "TO_CHAR(t.createdAt, 'YYYY-MM-DD')"
      : driver === "mysql" || driver === "mariadb"
        ? "DATE_FORMAT(t.createdAt, '%Y-%m-%d')"
        : null;
  if (!day) throw Error("unsupported_account_usage_database");
  const base = () =>
    transactions
      .createQueryBuilder("t")
      .where("t.userId = :userId", { userId })
      .andWhere("t.type = :type", { type: TransactionType.SPEND })
      .andWhere("t.status = :status", { status: TransactionStatus.APPROVED })
      .andWhere("t.createdAt >= :start AND t.createdAt <= :end", {
        start,
        end,
      });
  const modelQuery = base()
    .select("COALESCE(t.description, 'AI usage')", "name")
    .addSelect("SUM(ABS(t.creditsAmount))", "credits")
    .addSelect("COUNT(*)", "requests")
    .groupBy("t.description")
    .orderBy("credits", "DESC")
    .addOrderBy("name", "ASC");
  if (options.modelLimit !== undefined) modelQuery.limit(options.modelLimit);
  // Sequential reads so the same runner works with both MySQL and PostgreSQL.
  const daily = await base()
    .select(day, "day")
    .addSelect("SUM(ABS(t.creditsAmount))", "credits")
    .addSelect("COUNT(*)", "requests")
    .groupBy(day)
    .orderBy("day", "ASC")
    .getRawMany();
  const models = await modelQuery.getRawMany();
  return {
    ...summarizeUsage(daily, start, period),
    period,
    timezone: "UTC" as const,
    models: models.map((row) => ({
      name: String(row.name).replace(/^AI:\s*/, ""),
      credits: Number(row.credits),
      requests: Number(row.requests),
    })),
  };
}
