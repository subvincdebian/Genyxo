import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type { Repository } from "typeorm";
import { ActivityService } from "./activity.service";
import { ServiceSetting } from "./daily.entity";
import { DailyMetrics } from "./daily-metrics.service";

export const MAINTENANCE_REPORT = "maintenance";

@Injectable()
export class MaintenanceLog {
  private readonly logger = new Logger(MaintenanceLog.name);

  constructor(
    @InjectRepository(ServiceSetting)
    private readonly settings: Repository<ServiceSetting>,
    private readonly activity: ActivityService,
    private readonly daily: DailyMetrics,
  ) {}

  steps() {
    return {
      metrics: () => this.daily.maintain(),
      activity: () => this.activity.forgetOld(),
    };
  }

  async save(report: Record<string, unknown>) {
    try {
      await this.settings.save({
        name: MAINTENANCE_REPORT,
        value: report,
        updatedBy: null,
        updatedAt: new Date(),
      });
    } catch {
      this.logger.warn("The maintenance report was not saved");
    }
  }

  last() {
    return this.settings.findOne({ where: { name: MAINTENANCE_REPORT } });
  }
}
