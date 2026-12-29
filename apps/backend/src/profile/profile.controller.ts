import {
  Param,
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
  Res,
  Query,
  BadRequestException,
  Optional,
  ParseIntPipe,
  DefaultValuePipe,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import type { FastifyReply } from "fastify";
import { UsersService } from "../users/users.service";
import { InteractionSettingsDto } from "./dto/interaction-settings.dto";
import { TransactionsQueryDto } from "./dto/transactions-query.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { clearedSessionCookie } from "../auth/session-cookie";
import { StaffAccess } from "../staff/staff-access.service";
import { ProfileService } from "./profile.service";
import { ChangePasswordDto } from "./dto/account-security.dto";
import { TransactionType } from "../transactions/transaction.entity";

@ApiTags("Profile")
@ApiBearerAuth("JWT-auth")
@Controller("profile")
export class ProfileController {
  constructor(
    private usersService: UsersService,
    private profileService: ProfileService,
    @Optional() private staff?: StaffAccess,
  ) {}

  @UseGuards(AuthGuard("jwt"))
  @ApiOperation({ summary: "Get current authenticated user profile" })
  @Get()
  async getProfile(@Request() req) {
    const userId = req.user.id;
    const user = await this.usersService.findOneById(userId);

    if (!user) {
      return { error: "User not found" };
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      credits: user.credits,
      avatar: user.avatar,
      referralBalance: user.referralBalance || 0,
      ...((await this.staff?.isActive(userId)) ? { staff: true } : {}),
    };
  }

  /**
   * The signed-in account's uploaded avatar. Its URL carries a content
   * version, so the browser may keep it for a year and a new upload gets a
   * new URL.
   */
  @UseGuards(AuthGuard("jwt"))
  @ApiOperation({ summary: "Current user's uploaded avatar image" })
  @Get("avatar")
  async avatar(@Request() req, @Res() reply: FastifyReply) {
    const image = await this.usersService.avatarImage(req.user.id);
    if (!image) return reply.status(404).send();
    return reply
      .header("Content-Type", image.type)
      .header("Cache-Control", "private, max-age=31536000, immutable")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'")
      .send(image.body);
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("update")
  async updateProfile(
    @Request() req,
    @Body() updateProfileDto: UpdateProfileDto,
  ) {
    await this.usersService.updateUser(req.user.id, updateProfileDto);
    return { status: "success" };
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("affiliate")
  async getAffiliateStats(@Request() req) {
    return this.usersService.getAffiliateStats(req.user.id);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("transactions")
  async getTransactions(
    @Request() req,
    @Query() paginationQuery: TransactionsQueryDto,
  ) {
    const type = paginationQuery.type;
    if (type && !Object.values(TransactionType).includes(type))
      throw new BadRequestException("Invalid transaction type");
    return this.usersService.getUserTransactions(
      req.user.id,
      paginationQuery,
      type,
    );
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("usage")
  @ApiQuery({ name: "period", required: false, enum: [7, 30, 90] })
  usage(
    @Request() req,
    @Query("period", new DefaultValuePipe(30), ParseIntPipe) period: number,
  ) {
    return this.profileService.usage(req.user.id, period);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("security")
  security(@Request() req) {
    return this.profileService.security(req.user.id);
  }

  @UseGuards(AuthGuard("jwt"))
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post("password")
  password(@Request() req, @Body() body: ChangePasswordDto) {
    return this.profileService.changePassword(
      req.user.id,
      body.currentPassword,
      body.newPassword,
    );
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("logout")
  async logout(
    @Request() req,
    @Res({ passthrough: true })
    reply: { header(name: string, value: string): unknown },
  ) {
    await this.usersService.revokeSession(req.user.id, req.user.sessionId);
    this.profileService.disconnectSession(req.user.sessionId);
    reply.header("Set-Cookie", clearedSessionCookie());
    return { status: "success" };
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("sessions")
  sessions(@Request() req) {
    return this.usersService.listSessions(req.user.id, req.user.sessionId);
  }
  @UseGuards(AuthGuard("jwt"))
  @Get("security-history")
  securityHistory(@Request() req, @Query("cursor") cursor?: unknown) {
    // A repeated ?cursor= arrives as an array; only one short string is valid.
    if (
      cursor !== undefined &&
      (typeof cursor !== "string" || cursor.length > 512)
    )
      throw new BadRequestException("Invalid history cursor");
    return this.usersService.securityHistory(req.user.id, cursor);
  }
  @UseGuards(AuthGuard("jwt"))
  @Get("interaction-settings")
  interactionSettings(@Request() req) {
    return this.usersService.interactionSettings(req.user.id);
  }
  @UseGuards(AuthGuard("jwt"))
  @Post("interaction-settings")
  updateInteractionSettings(
    @Request() req,
    @Body() body: InteractionSettingsDto,
  ) {
    return this.profileService.updateInteractionSettings(req.user.id, {
      ...body,
    });
  }
  @UseGuards(AuthGuard("jwt"))
  @Post("sessions/:id/revoke")
  async revokeSession(@Request() req, @Param("id") id: string) {
    if (!/^[a-f0-9]{64}$/.test(id))
      throw new BadRequestException("Invalid session");
    const ids = await this.usersService.revokeDevice(req.user.id, id);
    for (const sessionId of ids)
      this.profileService.disconnectSession(sessionId);
    return { status: "success" };
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("logout-all")
  logoutAll(
    @Request() req,
    @Res({ passthrough: true })
    reply: { header(name: string, value: string): unknown },
  ) {
    reply.header("Set-Cookie", clearedSessionCookie());
    return this.profileService.revokeSessions(req.user.id);
  }
}
