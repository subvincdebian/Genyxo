import { Body, Controller, Get, HttpCode, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiTags } from "@nestjs/swagger";
import {
  StaffOnly,
  StaffPermission,
} from "../staff/staff-permission.decorator";
import { AnalyticsService } from "./analytics.service";
import { parseFunnelHits } from "./funnel-events";

@ApiTags("Analytics")
@Controller("analytics")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** Anonymous funnel counters from the site (sendBeacon batches). */
  @Post("events")
  @HttpCode(204)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async events(@Body() body: unknown): Promise<void> {
    await this.analytics.record(parseFunnelHits(body));
  }

  /** The marketing funnel for the last N days (admins only). */
  @Get("funnel")
  @StaffOnly()
  @StaffPermission("metrics.read")
  funnel(@Query("days") days?: string) {
    return this.analytics.funnel(Number(days) || 30);
  }
}
