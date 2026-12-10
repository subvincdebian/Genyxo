import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Between, Repository } from "typeorm";
import { FunnelDaily } from "./funnel-daily.entity";
import {
  FUNNEL_STEPS,
  type FunnelEvent,
  type FunnelHit,
} from "./funnel-events";

const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @InjectRepository(FunnelDaily)
    private readonly rows: Repository<FunnelDaily>,
  ) {}

  /** Adds hits to today's counters. Never throws: analytics must not break a request. */
  async record(hits: FunnelHit[]): Promise<void> {
    if (!hits.length) return;
    const totals = new Map<string, FunnelHit & { count: number }>();
    for (const hit of hits) {
      const key = `${hit.event}\u0000${hit.label}`;
      const entry = totals.get(key) ?? { ...hit, count: 0 };
      entry.count += 1;
      totals.set(key, entry);
    }
    const day = today();
    try {
      const entries = Array.from(totals.values());
      const placeholders = entries.map(() => "(?, ?, ?, ?)").join(", ");
      const params: Array<string | number> = [];
      for (const { event, label, count } of entries) {
        params.push(day, event, label, count);
      }
      await this.rows.query(
        `INSERT INTO funnel_daily (day, event, label, count) VALUES ${placeholders} ON DUPLICATE KEY UPDATE count = count + VALUES(count)`,
        params,
      );
    } catch (error) {
      this.logger.warn(
        `Funnel counters not saved: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    }
  }

  /** Server-side events (sign-up, verification) count once each. */
  track(event: FunnelEvent, label = ""): Promise<void> {
    return this.record([{ event, label }]);
  }

  /** Totals for the last `days` days and the ordered funnel with conversion. */
  async funnel(days = 30) {
    const span = Math.min(Math.max(Math.round(days) || 30, 1), 365);
    const end = new Date();
    const start = new Date(end.getTime() - (span - 1) * 86_400_000);
    const rows = await this.rows.find({
      where: {
        day: Between(
          start.toISOString().slice(0, 10),
          end.toISOString().slice(0, 10),
        ),
      },
    });
    const totals: Record<string, Record<string, number>> = {};
    for (const row of rows) {
      totals[row.event] ??= {};
      totals[row.event][row.label] =
        (totals[row.event][row.label] ?? 0) + row.count;
    }
    const sum = (event: string, label?: string) =>
      label === undefined
        ? Object.values(totals[event] ?? {}).reduce((a, b) => a + b, 0)
        : (totals[event]?.[label] ?? 0);
    const first = sum(FUNNEL_STEPS[0].event) || 0;
    let previous = first;
    const steps = FUNNEL_STEPS.map((step) => {
      const count = sum(step.event, step.label);
      const row = {
        event: step.event,
        label: step.label ?? null,
        count,
        fromPrevious: previous ? count / previous : null,
        fromStart: first ? count / first : null,
      };
      previous = count;
      return row;
    });
    return {
      from: start.toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10),
      steps,
      totals,
    };
  }
}
