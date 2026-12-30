import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from "class-validator";
import { AuditService } from "../audit/audit.service";
import { AuditAction } from "../audit/entities/audit-log.entity";
import { toCsv } from "../staff/csv";
import type { StaffActor } from "../staff/staff.guard";
import {
  Staff,
  StaffOnly,
  StaffPermission,
  StaffSensitive,
} from "../staff/staff-permission.decorator";
import { MAX_DAYS, readPeriod } from "./days";
import { PriceWatch } from "./price-watch.service";
import { ProductMetrics } from "./product-metrics.service";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BOARD_DAYS = [28, 90, 365] as const;

class PeriodDto {
  @IsOptional()
  @Matches(DAY)
  from?: string;

  @IsOptional()
  @Matches(DAY)
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_DAYS)
  days?: number;
}

class BoardDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn(BOARD_DAYS)
  days?: (typeof BOARD_DAYS)[number];
}

@ApiExcludeController()
@Controller("staff-api/metrics")
@StaffOnly()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class InsightsController {
  constructor(
    private readonly metrics: ProductMetrics,
    private readonly audit: AuditService,
    private readonly watch: PriceWatch,
  ) {}

  @Get("overview")
  @StaffPermission("metrics.read")
  overview(@Query() query: PeriodDto) {
    return this.metrics.overview(readPeriod(query));
  }

  @Get("growth")
  @StaffPermission("metrics.read")
  growth(@Query() query: PeriodDto) {
    return this.metrics.growth(readPeriod(query));
  }

  @Get("ai")
  @StaffPermission("metrics.read")
  ai(@Query() query: PeriodDto) {
    return this.metrics.ai(readPeriod(query));
  }

  @Get("revenue")
  @StaffPermission("revenue.read")
  revenue(@Query() query: PeriodDto) {
    return this.metrics.revenue(readPeriod(query));
  }

  @Get("prices")
  @StaffPermission("prices.read")
  prices(@Query() query: PeriodDto) {
    return this.metrics.prices(readPeriod(query));
  }

  @Get("prices/watch")
  @StaffPermission("prices.read")
  async priceWatch() {
    return { report: await this.watch.last() };
  }

  @Post("prices/watch")
  @StaffPermission("prices.read")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async checkPrices() {
    await this.watch.check().catch(() => {
      throw new BadGatewayException("OpenRouter did not answer. Try again.");
    });
    return { report: await this.watch.last() };
  }

  @Get("board")
  @StaffPermission("board.read")
  board(@Query() query: BoardDto) {
    return this.metrics.board(readPeriod({ days: query.days ?? 90 }));
  }

  @Get("revenue/export")
  @StaffSensitive("revenue.read")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="revenue.csv"')
  async revenueFile(@Staff() actor: StaffActor, @Query() query: PeriodDto) {
    return this.file(
      actor,
      "revenue",
      await this.metrics.revenue(readPeriod(query)),
    );
  }

  @Get(":report/export")
  @StaffSensitive("metrics.export")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="metrics.csv"')
  async reportFile(
    @Staff() actor: StaffActor,
    @Param("report") report: string,
    @Query() query: PeriodDto,
  ) {
    const period = readPeriod(query);
    if (report === "overview")
      return this.file(actor, report, await this.metrics.overview(period));
    if (report === "growth")
      return this.file(actor, report, await this.metrics.growth(period));
    if (report === "ai")
      return this.file(actor, report, await this.metrics.ai(period));
    throw new BadRequestException("There is no such report.");
  }

  private async file(
    actor: StaffActor,
    report: string,
    data: { days: string[]; series: Record<string, number[]> },
  ) {
    await this.audit.record({
      action: AuditAction.DATA_EXPORTED,
      actorId: actor.userId,
      resource: "metrics",
      resourceId: report,
      newValues: { rows: data.days.length },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    const names = Object.keys(data.series);
    return toCsv(
      ["day", ...names],
      data.days.map((day, index) => [
        day,
        ...names.map((name) => data.series[name][index]),
      ]),
    );
  }
}
