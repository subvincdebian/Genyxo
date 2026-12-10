import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Req,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { timingSafeEqual } from "crypto";
import { MetricsService } from "./metrics.service";
import { ApiTags, ApiOperation } from "@nestjs/swagger";

function isInternalIp(ip: string | undefined): boolean {
  if (!ip) return false;
  const clean = ip.replace(/^::ffff:/i, "").trim();
  if (clean === "127.0.0.1" || clean === "::1" || clean === "localhost") {
    return true;
  }
  if (clean.startsWith("10.") || clean.startsWith("192.168.")) return true;
  const m = clean.match(/^172\.(\d+)\./);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

@ApiTags("Metrics")
@SkipThrottle()
@Controller("metrics")
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @ApiOperation({ summary: "Prometheus scraping metrics endpoint" })
  @Get()
  @Header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
  async getMetrics(@Req() req: any): Promise<string> {
    const expectedToken = process.env.METRICS_SCRAPE_TOKEN?.trim();
    if (expectedToken) {
      const auth = String(req?.headers?.authorization || "");
      const provided = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      const a = Buffer.from(provided, "utf8");
      const b = Buffer.from(expectedToken, "utf8");
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        throw new ForbiddenException("Metrics endpoint is restricted");
      }
      return this.metricsService.getMetrics();
    }

    const remoteIp =
      req?.raw?.socket?.remoteAddress || req?.socket?.remoteAddress || req?.ip;
    if (!isInternalIp(remoteIp)) {
      throw new ForbiddenException("Metrics endpoint is restricted");
    }

    return this.metricsService.getMetrics();
  }
}
