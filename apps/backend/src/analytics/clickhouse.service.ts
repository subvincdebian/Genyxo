import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export interface UsageEventRecord {
  event_id?: string;
  event_time?: string;
  org_id: string;
  user_id: string;
  model: string;
  provider: string;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  ttft_ms: number;
  tpot_ms: number;
  usd_cost_micros: number;
  ledger_tx_id: string;
  status?: "ok" | "error";
}

export interface FunnelEventRecord {
  event_id?: string;
  event_time?: string;
  org_id: string;
  user_id: string;
  session_id: string;
  event_name: string;
  properties_json?: string;
}

export interface OrgSpendSummaryRow {
  model: string;
  request_count: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  usd_cost_micros: number;
  p50_ttft_ms: number;
  p95_ttft_ms: number;
  p95_tpot_ms: number;
}

export interface OrgSpendTimeseriesPoint {
  hour: string;
  usd_cost_micros: number;
  total_tokens: number;
  request_count: number;
}

@Injectable()
export class ClickHouseAnalyticsService implements OnModuleDestroy {
  private readonly logger = new Logger(ClickHouseAnalyticsService.name);
  private readonly baseUrl: string;
  private readonly database: string;
  private readonly user: string;
  private readonly password: string;
  private readonly usageBuffer: UsageEventRecord[] = [];
  private readonly funnelBuffer: FunnelEventRecord[] = [];
  private readonly flushIntervalMs = 2000;
  private readonly maxBatchSize = 500;
  private flushTimer?: NodeJS.Timeout;

  constructor(private readonly configService: ConfigService) {
    this.baseUrl = this.configService.get<string>(
      "CLICKHOUSE_URL",
      "http://clickhouse:8123",
    );
    this.database = this.configService.get<string>(
      "CLICKHOUSE_DB",
      "genyxo_analytics",
    );
    this.user = this.configService.get<string>("CLICKHOUSE_USER", "genyxo");
    this.password = this.configService.get<string>("CLICKHOUSE_PASSWORD", "");

    this.flushTimer = setInterval(() => {
      void this.flushAll();
    }, this.flushIntervalMs);
    this.flushTimer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
    }
    await this.flushAll();
  }

  enqueueUsageEvent(event: UsageEventRecord): void {
    this.usageBuffer.push({
      ...event,
      event_time:
        event.event_time ??
        new Date().toISOString().replace("T", " ").replace("Z", ""),
      status: event.status ?? "ok",
    });
    if (this.usageBuffer.length >= this.maxBatchSize) {
      void this.flushUsageEvents();
    }
  }

  enqueueFunnelEvent(event: FunnelEventRecord): void {
    this.funnelBuffer.push({
      ...event,
      event_time:
        event.event_time ??
        new Date().toISOString().replace("T", " ").replace("Z", ""),
      properties_json: event.properties_json ?? "{}",
    });
    if (this.funnelBuffer.length >= this.maxBatchSize) {
      void this.flushFunnelEvents();
    }
  }

  async flushAll(): Promise<void> {
    await Promise.all([this.flushUsageEvents(), this.flushFunnelEvents()]);
  }

  async flushUsageEvents(): Promise<number> {
    if (this.usageBuffer.length === 0) return 0;
    const batch = this.usageBuffer.splice(0, this.maxBatchSize);
    const payload = batch.map((row) => JSON.stringify(row)).join("\n");
    await this.insertJsonEachRow("usage_events", payload);
    return batch.length;
  }

  async flushFunnelEvents(): Promise<number> {
    if (this.funnelBuffer.length === 0) return 0;
    const batch = this.funnelBuffer.splice(0, this.maxBatchSize);
    const payload = batch.map((row) => JSON.stringify(row)).join("\n");
    await this.insertJsonEachRow("funnel_events", payload);
    return batch.length;
  }

  /**
   * Queries pre-aggregated `usage_hourly_agg` materialized view (<100ms over millions of events).
   */
  async getOrgSpendByModel(
    orgId: string,
    hours = 24,
  ): Promise<OrgSpendSummaryRow[]> {
    const safeHours = Math.max(1, Math.min(24 * 90, Math.floor(hours)));
    const safeOrgId = this.escapeString(orgId);
    const sql = `
      SELECT
        model,
        toUInt64(countMerge(request_count)) AS request_count,
        toUInt64(sumMerge(input_tokens)) AS input_tokens,
        toUInt64(sumMerge(output_tokens)) AS output_tokens,
        toUInt64(sumMerge(cached_tokens)) AS cached_tokens,
        toInt64(sumMerge(usd_cost_micros)) AS usd_cost_micros,
        round(quantilesMerge(0.5, 0.95, 0.99)(ttft_quantiles)[1], 2) AS p50_ttft_ms,
        round(quantilesMerge(0.5, 0.95, 0.99)(ttft_quantiles)[2], 2) AS p95_ttft_ms,
        round(quantilesMerge(0.5, 0.95, 0.99)(tpot_quantiles)[2], 2) AS p95_tpot_ms
      FROM ${this.database}.usage_hourly_agg
      WHERE org_id = '${safeOrgId}'
        AND hour >= now() - INTERVAL ${safeHours} HOUR
      GROUP BY model
      ORDER BY usd_cost_micros DESC
      FORMAT JSON
    `;
    const res = await this.queryJson<OrgSpendSummaryRow>(sql);
    return res ?? [];
  }

  async getOrgSpendTimeseries(
    orgId: string,
    hours = 24,
  ): Promise<OrgSpendTimeseriesPoint[]> {
    const safeHours = Math.max(1, Math.min(24 * 90, Math.floor(hours)));
    const safeOrgId = this.escapeString(orgId);
    const sql = `
      SELECT
        formatDateTime(hour, '%Y-%m-%dT%H:00:00Z') AS hour,
        toInt64(sumMerge(usd_cost_micros)) AS usd_cost_micros,
        toUInt64(sumMerge(input_tokens) + sumMerge(output_tokens)) AS total_tokens,
        toUInt64(countMerge(request_count)) AS request_count
      FROM ${this.database}.usage_hourly_agg
      WHERE org_id = '${safeOrgId}'
        AND hour >= now() - INTERVAL ${safeHours} HOUR
      GROUP BY hour
      ORDER BY hour ASC
      FORMAT JSON
    `;
    const res = await this.queryJson<OrgSpendTimeseriesPoint>(sql);
    return res ?? [];
  }

  private async insertJsonEachRow(
    table: string,
    ndjson: string,
  ): Promise<void> {
    const url = `${this.baseUrl}/?query=${encodeURIComponent(
      `INSERT INTO ${this.database}.${table} FORMAT JSONEachRow`,
    )}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.authHeaders(),
        body: ndjson,
      });
      if (!res.ok) {
        this.logger.warn(
          `ClickHouse insert failed (${res.status}): ${await res.text()}`,
        );
      }
    } catch (err) {
      this.logger.debug(
        `ClickHouse unavailable for ${table} batch flush: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async queryJson<T>(sql: string): Promise<T[] | null> {
    try {
      const res = await fetch(this.baseUrl, {
        method: "POST",
        headers: this.authHeaders(),
        body: sql,
      });
      if (!res.ok) {
        this.logger.warn(
          `ClickHouse query failed (${res.status}): ${await res.text()}`,
        );
        return null;
      }
      const json = (await res.json()) as { data?: T[] };
      return json.data ?? [];
    } catch (err) {
      this.logger.debug(
        `ClickHouse query unavailable: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "text/plain; charset=utf-8",
      "X-ClickHouse-User": this.user,
    };
    if (this.password) {
      headers["X-ClickHouse-Key"] = this.password;
    }
    return headers;
  }

  private escapeString(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  }
}
