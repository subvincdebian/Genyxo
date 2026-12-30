import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type { Repository } from "typeorm";
import { ActivityService } from "./activity.service";
import { ServiceSetting } from "./daily.entity";
import { DailyMetrics } from "./daily-metrics.service";
import { PriceWatch } from "./price-watch.service";

export const MAINTENANCE_REPORT = "maintenance";
const WEEK = 6.5 * 86_400_000;

@Injectable()
export class MaintenanceLog {
  private readonly logger = new Logger(MaintenanceLog.name);

  constructor(
    @InjectRepository(ServiceSetting)
    private readonly settings: Repository<ServiceSetting>,
    private readonly activity: ActivityService,
    private readonly daily: DailyMetrics,
    private readonly prices: PriceWatch,
  ) {}

  steps() {
    return {
      metrics: () => this.daily.maintain(),
      activity: () => this.activity.forgetOld(),
      prices: () => this.prices.monthly(),
    };
  }

  async due(now = Date.now()) {
    const saved = await this.last();
    return (
      !saved ||
      now - new Date(saved.updatedAt).getTime() >= WEEK ||
      Object.values(saved.value).includes("failed")
    );
  }

  async note(report: Record<string, unknown>) {
    const saved = await this.last();
    if (saved) await this.write({ ...saved.value, ...report }, saved.updatedAt);
  }

  async save(report: Record<string, unknown>) {
    await this.write(report, new Date());
  }

  private async write(value: Record<string, unknown>, updatedAt: Date) {
    try {
      await this.settings.save({
        name: MAINTENANCE_REPORT,
        value,
        updatedBy: null,
        updatedAt,
      });
    } catch {
      this.logger.warn("The maintenance report was not saved");
    }
  }

  last() {
    return this.settings.findOne({ where: { name: MAINTENANCE_REPORT } });
  }
}
