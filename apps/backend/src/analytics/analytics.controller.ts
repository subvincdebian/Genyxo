import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { ApiTags } from "@nestjs/swagger";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Role } from "../users/role.enum";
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
  @UseGuards(AuthGuard("jwt"), RolesGuard)
  @Roles(Role.ADMIN)
  funnel(@Query("days") days?: string) {
    return this.analytics.funnel(Number(days) || 30);
  }
}
