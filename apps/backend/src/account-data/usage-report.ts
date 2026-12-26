import { BadRequestException } from "@nestjs/common";
import type { Repository } from "typeorm";
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from "../transactions/transaction.entity";
import { summarizeUsage } from "../profile/profile-usage";

const DAY = 86_400_000;
export const MAX_DAYS = 366;

export function dayStart(value: unknown): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException("Invalid date");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestException("Invalid date");
  return date;
}
export function reportRange(from: unknown, to: unknown) {
  const start = dayStart(from);
  const last = dayStart(to);
  const days = Math.round((last.getTime() - start.getTime()) / DAY) + 1;
  if (days < 1 || days > MAX_DAYS)
    throw new BadRequestException("The period must be 1 to 366 days");
  return {
    start,
    end: new Date(last.getTime() + DAY),
    days,
    before: new Date(start.getTime() - days * DAY),
  };
}

export async function usageReport(
  transactions: Repository<Transaction>,
  userId: number,
  input: Readonly<{ from: unknown; to: unknown; model?: string }>,
) {
  const { start, end, days, before } = reportRange(input.from, input.to);
  const postgres = transactions.manager.connection.options.type === "postgres";
  const day = postgres
    ? "TO_CHAR(t.createdAt, 'YYYY-MM-DD')"
    : "DATE_FORMAT(t.createdAt, '%Y-%m-%d')";
  const spent = (from: Date, until: Date, model = input.model) => {
    const query = transactions
      .createQueryBuilder("t")
      .where("t.userId = :userId", { userId })
      .andWhere("t.type = :type", { type: TransactionType.SPEND })
      .andWhere("t.status = :status", { status: TransactionStatus.APPROVED })
      .andWhere("t.createdAt >= :from AND t.createdAt < :until", {
        from,
        until,
      });
    return model
      ? query.andWhere("t.description IN (:...names)", {
          names: [model, `AI: ${model}`],
        })
      : query;
  };
  const daily = await spent(start, end)
    .select(day, "day")
    .addSelect("SUM(ABS(t.creditsAmount))", "credits")
    .addSelect("COUNT(*)", "requests")
    .groupBy(day)
    .orderBy("day", "ASC")
    .getRawMany();
  const models = await spent(start, end, "")
    .select("COALESCE(t.description, 'AI usage')", "name")
    .addSelect("SUM(ABS(t.creditsAmount))", "credits")
    .addSelect("COUNT(*)", "requests")
    .groupBy("t.description")
    .orderBy("credits", "DESC")
    .limit(100)
    .getRawMany();
  const previous = await spent(before, start)
    .select("COALESCE(SUM(ABS(t.creditsAmount)), 0)", "credits")
    .addSelect("COUNT(*)", "requests")
    .getRawOne();
  return {
    ...summarizeUsage(daily, start, days),
    previousCredits: Number(previous?.credits || 0),
    previousRequests: Number(previous?.requests || 0),
    models: models.map((row) => ({
      name: String(row.name).replace(/^AI:\s*/, ""),
      credits: Number(row.credits),
      requests: Number(row.requests),
    })),
  };
}
