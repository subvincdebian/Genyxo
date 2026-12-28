import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AuthGuard } from "@nestjs/passport";
import { ClickHouseAnalyticsService } from "../analytics/clickhouse.service";
import { StripeBillingService } from "./stripe-billing.service";
import {
  OrgAccessGuard,
  OrgPermission,
  RequireOrgPermissions,
} from "../organizations/rbac-abac.policy";
import { UpdateSeatsDto } from "./billing.dto";

@Controller("billing")
export class OrgBillingController {
  constructor(
    private readonly clickhouse: ClickHouseAnalyticsService,
    private readonly stripeBilling: StripeBillingService,
  ) {}

  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.BILLING_READ)
  @Get("org/:orgId/dashboard")
  async getOrgSpendDashboard(
    @Param("orgId") orgId: string,
    @Query("hours") hoursRaw?: string,
  ) {
    const hours = Math.min(24 * 90, Math.max(1, Number(hoursRaw) || 24));
    const [byModel, timeseries, invoices] = await Promise.all([
      this.clickhouse.getOrgSpendByModel(orgId, hours),
      this.clickhouse.getOrgSpendTimeseries(orgId, hours),
      this.stripeBilling.orgInvoices(orgId),
    ]);

    const totalCostMicros = byModel.reduce(
      (acc, row) => acc + Number(row.usd_cost_micros || 0),
      0,
    );
    const totalRequests = byModel.reduce(
      (acc, row) => acc + Number(row.request_count || 0),
      0,
    );
    const totalTokens = byModel.reduce(
      (acc, row) =>
        acc + Number(row.input_tokens || 0) + Number(row.output_tokens || 0),
      0,
    );

    return {
      orgId,
      windowHours: hours,
      summary: {
        totalCostUsd: Number((totalCostMicros / 1_000_000).toFixed(6)),
        totalCostMicros,
        totalRequests,
        totalTokens,
      },
      byModel,
      timeseries,
      invoices,
    };
  }

  @UseGuards(AuthGuard("jwt"), OrgAccessGuard)
  @RequireOrgPermissions(OrgPermission.BILLING_MANAGE)
  @Post("org/:orgId/seats")
  async updateOrgSeats(
    @Param("orgId") orgId: string,
    @Body() body: UpdateSeatsDto,
  ) {
    return this.stripeBilling.setOrgSeats(orgId, body.seats);
  }

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post("webhooks/stripe")
  async handleStripeWebhook(
    @Req() req: { rawBody?: Buffer; body?: unknown },
    @Headers("stripe-signature") signature?: string,
  ) {
    return this.stripeBilling.handleWebhook(req.rawBody ?? "", signature);
  }
}
