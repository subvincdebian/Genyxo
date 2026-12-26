import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Request,
  HttpStatus,
  HttpCode,
  Headers,
  UseInterceptors,
  Param,
  ParseIntPipe,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import { countryFromHeaders } from "../chat/language/language-profile.service";
import { PaymentService } from "./payment.service";
import { BuyPackDto } from "./dto/payment.dto";
import { IdempotencyInterceptor } from "../common/interceptors/idempotency.interceptor";
import { Idempotent } from "../common/decorators/idempotent.decorator";
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiExcludeEndpoint,
} from "@nestjs/swagger";
import { timingSafeEqual } from "crypto";
import { PaymentReconciliationService } from "./payment-reconciliation.service";

@ApiTags("Payment")
@Controller("payment")
export class PaymentController {
  constructor(
    private paymentService: PaymentService,
    private reconciliation: PaymentReconciliationService,
  ) {}

  @ApiBearerAuth("JWT-auth")
  @UseGuards(AuthGuard("jwt"))
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86400 })
  // Clicks are capped per caller; the service also reuses an open invoice.
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @ApiOperation({ summary: "Purchase credit pack with idempotency support" })
  @Post("buy")
  @HttpCode(HttpStatus.OK)
  async buyPack(@Request() req, @Body() buyPackDto: BuyPackDto) {
    return this.paymentService.createPayment(
      req.user.id,
      buyPackDto.packId,
      buyPackDto.method,
      countryFromHeaders(req.headers ?? {}) || null,
    );
  }

  @ApiBearerAuth("JWT-auth")
  @UseGuards(AuthGuard("jwt"))
  @ApiOperation({ summary: "Newest unpaid order the buyer can return to" })
  @Get("orders/open")
  openOrder(@Request() req) {
    return this.paymentService.getOpenOrder(req.user.id);
  }

  @ApiBearerAuth("JWT-auth")
  @UseGuards(AuthGuard("jwt"))
  @ApiOperation({ summary: "Live status of one of the buyer's orders" })
  @Get("orders/:id")
  order(@Request() req, @Param("id", ParseIntPipe) id: number) {
    return this.paymentService.getOrder(req.user.id, id);
  }

  @ApiOperation({ summary: "Payment methods available at checkout" })
  @Get("methods")
  methods() {
    return this.paymentService.methods();
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post("webhook")
  @HttpCode(HttpStatus.OK)
  async webhook(@Headers() headers, @Body() payload: any, @Request() req) {
    const forwarded = headers["x-forwarded-for"];
    const ip =
      (typeof forwarded === "string"
        ? forwarded.split(",")[0]?.trim()
        : null) ||
      req.ip ||
      null;
    return this.paymentService.handleWebhook(headers, payload, { ip });
  }

  /**
   * Vercel Cron entry point for reconciliation. Vercel sends
   * "Authorization: Bearer <CRON_SECRET>"; without a configured secret the
   * route stays closed.
   */
  @ApiExcludeEndpoint()
  @SkipThrottle()
  @Get("reconcile")
  async reconcile(@Headers("authorization") authorization?: string) {
    const secret = process.env.CRON_SECRET;
    const given = Buffer.from(String(authorization || ""));
    const expected = Buffer.from(`Bearer ${secret || ""}`);
    if (
      !secret ||
      secret.length < 16 ||
      given.length !== expected.length ||
      !timingSafeEqual(given, expected)
    )
      throw new UnauthorizedException();
    return this.reconciliation.run("cron");
  }
}
