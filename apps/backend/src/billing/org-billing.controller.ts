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
import { AuthGuard } from "@nestjs/passport";
import { ClickHouseAnalyticsService } from "../analytics/clickhouse.service";
import { StripeBillingService } from "./stripe-billing.service";
import { OrgAdminGuard } from "./org-admin.guard";

@Controller("billing")
export class OrgBillingController {
  constructor(
    private readonly clickhouse: ClickHouseAnalyticsService,
    private readonly stripeBilling: StripeBillingService,
  ) {}

  @UseGuards(AuthGuard("jwt"), OrgAdminGuard)
  @Get("org/:orgId/dashboard")
  async getOrgSpendDashboard(
    @Param("orgId") orgId: string,
    @Query("hours") hoursRaw?: string,
    @Query("stripeCustomerId") stripeCustomerId?: string,
  ) {
    const hours = Number(hoursRaw) || 24;
    const [byModel, timeseries, invoices] = await Promise.all([
      this.clickhouse.getOrgSpendByModel(orgId, hours),
      this.clickhouse.getOrgSpendTimeseries(orgId, hours),
      stripeCustomerId
        ? this.stripeBilling.listOrgInvoices(stripeCustomerId)
        : Promise.resolve([]),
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

  @UseGuards(AuthGuard("jwt"), OrgAdminGuard)
  @Post("org/:orgId/seats")
  async updateOrgSeats(
    @Body() body: { subscriptionId: string; seatItemId: string; seats: number },
  ) {
    return this.stripeBilling.updateOrgSeats(body);
  }

  @Post("webhooks/stripe")
  async handleStripeWebhook(
    @Req() req: { rawBody?: Buffer; body?: unknown },
    @Headers("stripe-signature") signature?: string,
  ) {
    const payload = req.rawBody ?? JSON.stringify(req.body ?? {});
    return this.stripeBilling.handleWebhook(payload, signature);
  }
}
