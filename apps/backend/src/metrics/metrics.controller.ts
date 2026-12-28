import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Req,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { timingSafeEqual } from "crypto";
import { MetricsService } from "./metrics.service";
import { ApiTags, ApiOperation } from "@nestjs/swagger";

@ApiTags("Metrics")
@SkipThrottle()
@Controller("metrics")
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @ApiOperation({ summary: "Prometheus scraping metrics endpoint" })
  @Get()
  @Header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
  async getMetrics(@Req() req: any): Promise<string> {
    const expected = Buffer.from(
      process.env.METRICS_SCRAPE_TOKEN?.trim() || "",
      "utf8",
    );
    if (!expected.length) throw new NotFoundException();
    const auth = String(req?.headers?.authorization || "");
    const given = Buffer.from(
      auth.startsWith("Bearer ") ? auth.slice(7).trim() : "",
      "utf8",
    );
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      throw new ForbiddenException("Metrics endpoint is restricted");
    return this.metricsService.getMetrics();
  }
}
