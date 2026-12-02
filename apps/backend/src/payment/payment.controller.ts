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
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { SkipThrottle } from "@nestjs/throttler";
import { PaymentService } from "./payment.service";
import { BuyPackDto } from "./dto/payment.dto";
import { IdempotencyInterceptor } from "../common/interceptors/idempotency.interceptor";
import { Idempotent } from "../common/decorators/idempotent.decorator";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";

@ApiTags("Payment")
@Controller("payment")
export class PaymentController {
  constructor(private paymentService: PaymentService) {}

  @ApiBearerAuth("JWT-auth")
  @UseGuards(AuthGuard("jwt"))
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent({ required: false, ttlSeconds: 86400 })
  @ApiOperation({ summary: "Purchase credit pack with idempotency support" })
  @Post("buy")
  @HttpCode(HttpStatus.OK)
  async buyPack(@Request() req, @Body() buyPackDto: BuyPackDto) {
    return this.paymentService.createPayment(
      req.user.id,
      buyPackDto.packId,
      buyPackDto.method,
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

  @SkipThrottle()
  @Post("webhook")
  @HttpCode(HttpStatus.OK)
  async webhook(@Headers() headers, @Body() payload: any) {
    return this.paymentService.handleWebhook(headers, payload);
  }
}
