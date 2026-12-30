import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Optional } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { RedisService } from "@liaoliaots/nestjs-redis";
import type { Queue } from "bullmq";
import type { DataSource } from "typeorm";
import { AlertsService } from "../alerts/alerts.service";
import { MaintenanceLog } from "../metrics/maintenance-log.service";
import { PriceWatch } from "../metrics/price-watch.service";
import { ProductMetrics } from "../metrics/product-metrics.service";
import { QUEUE_NAMES } from "../queues/queue.constants";

const WAIT_MS = 2_000;

const FEATURES: Readonly<Record<string, readonly string[]>> = {
  googleSignIn: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  facebookSignIn: ["FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET"],
  payments: ["NOWPAYMENTS_API_KEY", "NOWPAYMENTS_IPN_SECRET"],
  cardPayments: ["NOWPAYMENTS_CARD_ENABLED"],
  billingEncryption: ["BILLING_ENCRYPTION_KEY"],
  paidModels: ["OPENROUTER_API_KEY"],
  gemini: ["GOOGLE_API_KEY"],
  groq: ["GROQ_API_KEY"],
  cloudflareModels: [
    "CLOUDFLARE_WORKERS_API_KEY|CLOUDFARE_WORKERS_API_KEY",
    "CLOUDFLARE_ACCOUNT_ID|CLOUDFLARE_WORKERS_ACCOUNT_ID|CLOUDFARE_WORKERS_ACCOUNT_ID",
  ],
  nvidiaModels: ["NVIDIA_API_KEY"],
  video: ["FAL_KEY"],
  dailyMaintenance: ["CRON_SECRET"],
  monitoring: ["METRICS_SCRAPE_TOKEN"],
  adminHost: ["ADMIN_HOST"],
};

function isSet(key: string) {
  const value = process.env[key]?.trim() ?? "";
  return Boolean(value) && !/^(?:0|false|no|your_.*)$/i.test(value);
}

async function works(check: () => Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined;
  const slow = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), WAIT_MS);
  });
  try {
    return await Promise.race([check().then(() => true), slow]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class SystemService {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly alerts: AlertsService,
    private readonly metrics: ProductMetrics,
    private readonly redis: RedisService,
    private readonly log: MaintenanceLog,
    private readonly prices: PriceWatch,
    @Optional()
    @InjectQueue(QUEUE_NAMES.EMAIL)
    private readonly emails?: Queue,
  ) {}

  private async queue() {
    if (!this.emails) return null;
    const queue = this.emails;
    const read = async (): Promise<Record<string, number>> => {
      const [counts, workers] = await Promise.all([
        queue.getJobCounts("waiting", "active", "delayed", "failed"),
        queue.getWorkersCount(),
      ]);
      return { ...counts, workers };
    };
    let result: Record<string, number> | undefined;
    const ok = await works(async () => {
      result = await read();
    });
    return {
      ok,
      waiting: result?.waiting ?? 0,
      active: result?.active ?? 0,
      delayed: result?.delayed ?? 0,
      failed: result?.failed ?? 0,
      workers: result?.workers ?? 0,
    };
  }

  private async maintenance() {
    const saved = await this.log.last();
    if (!saved) return null;
    return {
      at: saved.updatedAt,
      steps: Object.entries(saved.value).map(([name, result]) => ({
        name,
        ok: result !== "failed",
        count: typeof result === "number" ? result : null,
      })),
    };
  }

  async state() {
    const [database, cache, queue, maintenance, attention] = await Promise.all([
      works(() => this.source.query("SELECT 1")),
      works(() => this.redis.getOrThrow().ping()),
      this.queue(),
      this.maintenance(),
      this.metrics.attention(),
    ]);
    return {
      database,
      cache,
      queue,
      maintenance,
      alerts: this.alerts.channels(),
      features: Object.entries(FEATURES).map(([name, keys]) => ({
        name,
        on: keys.every((group) => group.split("|").some(isSet)),
      })),
      spend: attention.spend,
      updatedAt: new Date().toISOString(),
    };
  }

  async attention() {
    const [work, queue, maintenance, priceChanges] = await Promise.all([
      this.metrics.attention(),
      this.queue(),
      this.maintenance(),
      this.prices.urgent().catch(() => 0),
    ]);
    const { serviceUsd, todayUsd } = work.spend;
    return {
      stuckPayments: work.stuckPayments,
      oldTickets: work.oldTickets,
      failedJobs: queue?.failed ?? 0,
      failedSteps: maintenance?.steps.filter((step) => !step.ok).length ?? 0,
      priceChanges,
      spendShare: serviceUsd ? todayUsd / serviceUsd : null,
    };
  }
}
