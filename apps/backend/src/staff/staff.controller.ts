import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { SecondStep } from "./second-step.service";
import { StaffArrival } from "./staff-arrival.service";
import { AddStaffDto, StaffCodeDto, StaffRoleDto } from "./staff.dto";
import type { StaffActor } from "./staff.guard";
import {
  Staff,
  StaffOnly,
  StaffPermission,
  StaffSensitive,
  StaffSignedIn,
} from "./staff-permission.decorator";
import { StaffService } from "./staff.service";

@ApiExcludeController()
@Controller("staff-api")
@StaffOnly()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly secondStep: SecondStep,
    private readonly arrival: StaffArrival,
  ) {}

  @Get("session")
  @StaffSignedIn()
  session(@Staff() actor: StaffActor) {
    return this.staff.session(actor);
  }

  @Post("portal-link")
  @StaffSignedIn()
  @HttpCode(200)
  portalLink(@Staff() actor: StaffActor) {
    return this.arrival.leave(actor);
  }

  @Post("second-step/setup")
  @StaffSignedIn()
  @HttpCode(200)
  setup(@Staff() actor: StaffActor) {
    return this.secondStep.begin(actor);
  }

  @Post("second-step/confirm")
  @StaffSignedIn()
  @HttpCode(200)
  confirm(@Staff() actor: StaffActor, @Body() body: StaffCodeDto) {
    return this.secondStep.confirm(actor, body.code);
  }

  @Post("second-step/enter")
  @StaffSignedIn()
  @HttpCode(200)
  async enter(@Staff() actor: StaffActor, @Body() body: StaffCodeDto) {
    await this.secondStep.enter(actor, body.code);
    return this.staff.session(actor);
  }

  @Post("second-step/recovery-codes")
  @StaffSignedIn("fresh")
  @HttpCode(200)
  recoveryCodes(@Staff() actor: StaffActor) {
    return this.secondStep.renewCodes(actor);
  }

  @Get("team")
  @StaffPermission("team.read")
  async team() {
    return { items: await this.staff.team() };
  }

  @Post("team")
  @StaffSensitive("team.manage")
  async add(@Staff() actor: StaffActor, @Body() body: AddStaffDto) {
    await this.staff.add(actor, body.email, body.role);
    return this.team();
  }

  @Patch("team/:userId")
  @StaffSensitive("team.manage")
  async changeRole(
    @Staff() actor: StaffActor,
    @Param("userId", ParseIntPipe) userId: number,
    @Body() body: StaffRoleDto,
  ) {
    await this.staff.changeRole(actor, userId, body.role);
    return this.team();
  }

  @Post("team/:userId/suspend")
  @StaffSensitive("team.manage")
  @HttpCode(200)
  async suspend(
    @Staff() actor: StaffActor,
    @Param("userId", ParseIntPipe) userId: number,
  ) {
    await this.staff.suspend(actor, userId);
    return this.team();
  }

  @Post("team/:userId/restore")
  @StaffSensitive("team.manage")
  @HttpCode(200)
  async restore(
    @Staff() actor: StaffActor,
    @Param("userId", ParseIntPipe) userId: number,
  ) {
    await this.staff.restore(actor, userId);
    return this.team();
  }

  @Delete("team/:userId")
  @StaffSensitive("team.manage")
  async remove(
    @Staff() actor: StaffActor,
    @Param("userId", ParseIntPipe) userId: number,
  ) {
    await this.staff.remove(actor, userId);
    return this.team();
  }

  @Post("team/:userId/reset-second-step")
  @StaffSensitive("team.manage")
  @HttpCode(200)
  async resetSecondStep(
    @Staff() actor: StaffActor,
    @Param("userId", ParseIntPipe) userId: number,
  ) {
    await this.staff.resetSecondStep(actor, userId);
    return this.team();
  }
}
