import { Global, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AlertsModule } from "../alerts/alerts.module";
import { PricingService } from "../chat/pricing.service";
import { ActivityService } from "./activity.service";
import { AiUsageService } from "./ai-usage.service";
import {
  ActivityDaily,
  AiUsageDaily,
  MetricDaily,
  ServiceSetting,
} from "./daily.entity";
import { DailyMetrics } from "./daily-metrics.service";
import { InsightsController } from "./insights.controller";
import { MaintenanceLog } from "./maintenance-log.service";
import { MetricsService } from "./metrics.service";
import { MetricsController } from "./metrics.controller";
import { MetricsInterceptor } from "./metrics.interceptor";
import { ProductMetrics } from "./product-metrics.service";

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ActivityDaily,
      AiUsageDaily,
      MetricDaily,
      ServiceSetting,
    ]),
    AlertsModule,
  ],
  controllers: [MetricsController, InsightsController],
  providers: [
    MetricsService,
    MetricsInterceptor,
    PricingService,
    ActivityService,
    AiUsageService,
    DailyMetrics,
    ProductMetrics,
    MaintenanceLog,
  ],
  exports: [
    MetricsService,
    MetricsInterceptor,
    ActivityService,
    AiUsageService,
    DailyMetrics,
    ProductMetrics,
    MaintenanceLog,
  ],
})
export class MetricsModule {}
