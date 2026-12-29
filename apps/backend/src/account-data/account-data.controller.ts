import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { ConversationStateService } from "../chat/workspace/conversation-state.service";
import { AccountDataService, EXPORT_PARTS } from "./account-data.service";
import { AccountDeletionService } from "./account-deletion.service";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class RenameDeviceDto {
  @Matches(/^[a-f0-9]{64}$/) id!: string;
  @IsString() @MaxLength(60) name!: string;
}
export class DeleteAccountDto {
  @IsString() @MaxLength(255) email!: string;
}
export class UsageReportDto {
  @Matches(DATE) from!: string;
  @Matches(DATE) to!: string;
  @IsOptional() @IsString() @MaxLength(200) model?: string;
}
export class ExportDto {
  @IsIn(EXPORT_PARTS) part!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) after?: number;
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
}
export class RateAnswerDto {
  @IsInt() @Min(1) conversationId!: number;
  @IsInt() @Min(1) messageId!: number;
  @ValidateIf((body: RateAnswerDto) => body.rating !== null)
  @IsIn(["up", "down"])
  rating!: "up" | "down" | null;
}
export class OwnerProofDto {
  @IsOptional() @IsString() @MaxLength(12) code?: string;
}
type AuthRequest = { user: { id: number; sessionId?: string } };

const place = (req: AuthRequest) => `site:${req.user.sessionId ?? "none"}`;

@ApiTags("Account data")
@ApiBearerAuth("JWT-auth")
@UseGuards(AuthGuard("jwt"))
@Controller("profile/data")
export class AccountDataController {
  constructor(
    private readonly data: AccountDataService,
    private readonly deletion: AccountDeletionService,
    private readonly states: ConversationStateService,
  ) {}

  @Get("shares")
  shares(@Request() req: AuthRequest) {
    return this.data.shared(req.user.id);
  }
  @Get("devices")
  devices(@Request() req: AuthRequest) {
    return this.data.devices(req.user.id, req.user.sessionId);
  }
  @Post("devices/name")
  @HttpCode(200)
  rename(@Request() req: AuthRequest, @Body() body: RenameDeviceDto) {
    return this.data.renameDevice(req.user.id, body.id, body.name);
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get("files")
  files(@Request() req: AuthRequest) {
    return this.data.files(req.user.id);
  }
  @Get("ratings")
  ratings(@Request() req: AuthRequest) {
    return this.data.ratings(req.user.id);
  }
  @Post("ratings")
  @HttpCode(200)
  async rate(@Request() req: AuthRequest, @Body() body: RateAnswerDto) {
    const { conversationId, messageId, rating } = body;
    await this.states.mark(req.user.id, conversationId, messageId, { rating });
    return { conversationId, messageId, rating };
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("usage")
  usage(@Request() req: AuthRequest, @Query() query: UsageReportDto) {
    return this.data.usage(req.user.id, query);
  }
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Get("export")
  async export(@Request() req: AuthRequest, @Query() query: ExportDto) {
    await this.deletion.owner.require(req.user.id, place(req));
    if (!query.after) await this.deletion.tellAboutExport(req.user.id);
    return this.data.export(req.user.id, query);
  }
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post("proof")
  @HttpCode(200)
  proof(@Request() req: AuthRequest, @Body() body: OwnerProofDto) {
    const { owner } = this.deletion;
    return body.code
      ? owner.confirm(req.user.id, place(req), body.code)
      : owner.ask(req.user.id, place(req));
  }
  @Get("deletion")
  deletionStatus(@Request() req: AuthRequest) {
    return this.deletion.status(req.user.id);
  }
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("deletion")
  @HttpCode(200)
  async requestDeletion(
    @Request() req: AuthRequest,
    @Body() body: DeleteAccountDto,
  ) {
    await this.deletion.owner.require(req.user.id, place(req));
    return this.deletion.request(req.user.id, body.email);
  }
  @Post("deletion/cancel")
  @HttpCode(200)
  cancelDeletion(@Request() req: AuthRequest) {
    return this.deletion.cancel(req.user.id);
  }
}
