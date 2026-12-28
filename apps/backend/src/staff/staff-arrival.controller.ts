import { Body, Controller, HttpCode, Post, Req, Res } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { withSessionCookie } from "../auth/auth.controller";
import { ArrivalDto } from "./staff.dto";
import { StaffArrival } from "./staff-arrival.service";

@ApiExcludeController()
@Controller("staff-api/arrive")
@Throttle({ default: { limit: 10, ttl: 60_000 } })
export class StaffArrivalController {
  constructor(private readonly arrival: StaffArrival) {}

  @Post()
  @HttpCode(200)
  async arrive(
    @Body() body: ArrivalDto,
    @Req() request: { headers?: Record<string, unknown> },
    @Res({ passthrough: true }) reply: Parameters<typeof withSessionCookie>[0],
  ) {
    return withSessionCookie(
      reply,
      await this.arrival.arrive(body.code, request),
    );
  }
}
