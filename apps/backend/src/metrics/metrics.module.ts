import { Global, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AlertsModule } from "../alerts/alerts.module";
import { PricingService } from "../chat/pricing.service";
import { ActivityService } from "./activity.service";
import { AiUsageService } from "./ai-usage.service";
import {
  ActivityDaily,
  AiFailureDaily,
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
import { PriceWatch } from "./price-watch.service";
import { ProductMetrics } from "./product-metrics.service";

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ActivityDaily,
      AiFailureDaily,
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
    PriceWatch,
  ],
  exports: [
    MetricsService,
    MetricsInterceptor,
    ActivityService,
    AiUsageService,
    DailyMetrics,
    ProductMetrics,
    MaintenanceLog,
    PriceWatch,
  ],
})
export class MetricsModule {}
